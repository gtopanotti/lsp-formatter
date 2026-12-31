import { E_PALAVRA, achar_apelido, ler_select } from "./colunas_do_select";
import { comparar_nomes } from "./avisos_de_nomes";
import { achar_colunas_de_fora } from "./membros";
import { nome_da_funcao } from "./nos_do_fonte";
import { Ocorrencia, Trecho, agrupar } from "./ocorrencias";
import { FIM_DO_FROM, ParteDoSql, partes_da_expressao } from "./partes_do_sql";
import { Aviso, Fonte, Regra } from "./regras";

/* cursorSemFechar, colunaForaDoSelect, colunasDoCursor e sqlSenior2 */
export function avisar_sql(fonte: Fonte, ligada: (regra: Regra) => boolean): Aviso[] {
    return [
        ...(ligada("cursorSemFechar") ? cursores_sem_fechar(fonte) : []),
        ...(ligada("colunaForaDoSelect") ? colunas_de_fora(fonte) : []),
        ...(ligada("colunasDoCursor") ? colunas_diferentes(fonte) : []),
        ...(ligada("sqlSenior2") ? fora_do_senior2(fonte) : []),
    ];
}

/* O grupo de cada nome, pelo offset em que ele começa: cursores de mesmo nome, cada um com o "Definir" da sua
 * função, são outros cursores */
function ler_grupos(ocorrencias: Ocorrencia[]): Map<number, number> {
    const grupos = agrupar(ocorrencias);
    return new Map(ocorrencias.map(({ inicio }, i) => [inicio, grupos[i]]));
}

/* Basta um fechamento do mesmo cursor em qualquer lugar do arquivo, porque ele pode estar em outra função ou em
 * outro caminho. Cursor sem "Definir" aqui é de outro arquivo, e quem fecha pode ser ele. */
function cursores_sem_fechar({ ocorrencias, nos }: Fonte): Aviso[] {
    const grupos = ler_grupos(ocorrencias);
    const definidos = new Set(ocorrencias.filter((o) => o.papel === "declaracao").map((o) => grupos.get(o.inicio)));
    const abertos = new Map<number, Trecho & { valor: string; fechar: string }>();
    const fechados = new Set<number>();
    const nomes_fechados = new Set<string>();
    for (const chamada of nos.chamadas) {
        const { funcao, argumentos, inicio, fim } = chamada;
        const objeto = funcao.tipo === "membro" ? funcao.objeto : argumentos[0];
        if (objeto?.tipo !== "nome") continue;
        const { valor, texto: nome } = objeto.token;
        const cursor = grupos.get(objeto.token.inicio);
        if (cursor === undefined) continue;
        const comando = funcao.tipo === "membro" ? funcao.nome?.valor : nome_da_funcao(chamada);
        if (comando === "abrircursor" || comando === "sql_abrircursor") {
            const fechar = comando === "abrircursor" ? `${nome}.FecharCursor();` : `SQL_FecharCursor(${nome});`;
            if (!abertos.has(cursor)) abertos.set(cursor, { inicio, fim, valor, fechar });
        } else if (comando === "fecharcursor" || comando === "sql_fecharcursor" || comando === "sql_destruir") {
            fechados.add(cursor);
            nomes_fechados.add(valor);
        }
    }

    const avisos: Aviso[] = [];
    for (const [cursor, { inicio, fim, valor, fechar }] of abertos)
        if (definidos.has(cursor) && !fechados.has(cursor))
            avisos.push({
                codigo: "cursorSemFechar",
                mensagem:
                    `Cursor aberto e nunca fechado neste arquivo: falta "${fechar}" depois de usar os dados` +
                    (nomes_fechados.has(valor) ? ". O que é fechado em outra função tem o mesmo nome, mas é outro cursor" : ""),
                inicio,
                fim,
            });
    return avisos;
}

/* Um aviso por coluna de cada cursor, no primeiro lugar em que ela aparece. Cursor sem "Definir" aqui é de outro arquivo,
 * e o SELECT pode ser de lá. */
function colunas_de_fora({ texto, arvore, ocorrencias, nos }: Fonte): Aviso[] {
    const grupos = ler_grupos(ocorrencias);
    const definidos = new Set(ocorrencias.filter((o) => o.papel === "declaracao").map((o) => grupos.get(o.inicio)));
    const grupo_de = (offset: number) => {
        const grupo = grupos.get(offset);
        return definidos.has(grupo) ? grupo : undefined;
    };
    const vistas = new Set<string>();
    const avisos: Aviso[] = [];
    for (const { membro, coluna, colunas, select } of achar_colunas_de_fora(texto, arvore, nos, grupo_de)) {
        const chave = `${grupos.get(membro.inicio)}.${coluna.valor}`;
        if (vistas.has(chave)) continue;
        vistas.add(chave);
        const certa = colunas.find((c) => comparar_nomes(coluna.valor, c.toLowerCase()) === "certa");
        const linha = texto.slice(0, select.inicio).split("\n").length;
        avisos.push({
            codigo: "colunaForaDoSelect",
            mensagem:
                `A coluna "${coluna.texto}" não está no SELECT deste cursor (linha ${linha})` +
                (certa ? `. Seria "${certa}"?` : ": acrescente-a lá ou confira o nome"),
            inicio: coluna.inicio,
            fim: coluna.fim,
            conserto: certa ? { tipo: "trocar", por: certa } : undefined,
        });
    }
    return avisos;
}

/* Um aviso por cursor, no primeiro SELECT com outra quantidade de colunas */
function colunas_diferentes({ texto, ocorrencias, nos }: Fonte): Aviso[] {
    const grupos = ler_grupos(ocorrencias);
    const primeiros = new Map<number, { colunas: number; linha: number }>();
    const avisados = new Set<number>();
    const avisos: Aviso[] = [];
    for (const { alvo, sql, inicio } of nos.cursores) {
        if (alvo.objeto.tipo !== "nome") continue;
        const cursor = grupos.get(alvo.objeto.token.inicio);
        const { completa, colunas: lidas } = ler_select(texto, sql);
        const colunas = lidas.length;
        if (cursor === undefined || !completa || !colunas || avisados.has(cursor)) continue;
        const primeiro = primeiros.get(cursor);
        if (!primeiro) primeiros.set(cursor, { colunas, linha: texto.slice(0, inicio).split("\n").length });
        else if (primeiro.colunas !== colunas) {
            avisados.add(cursor);
            avisos.push({
                codigo: "colunasDoCursor",
                mensagem:
                    `Este SELECT tem ${colunas} coluna(s) e o da linha ${primeiro.linha}, no mesmo cursor, ` +
                    `${primeiro.colunas}: use outro cursor ou a mesma quantidade`,
                inicio: alvo.inicio,
                fim: alvo.fim,
            });
        }
    }
    return avisos;
}

// * SQL Senior 2

const FUNCOES_DO_BANCO = new Set([
    "cast",
    "coalesce",
    "convert",
    "dateadd",
    "datediff",
    "decode",
    "getdate",
    "ifnull",
    "isnull",
    "left",
    "len",
    "nvl",
    "nvl2",
    "string_split",
    "substring",
    "to_char",
    "to_date",
    "to_number",
]);

/* Entre duas tabelas do FROM */
const LIGA_TABELAS = new Set(["inner", "left", "right", "full", "cross", "outer", "natural", "with", "__inserir"]);

/* Onde se está em cada nível de parênteses: na lista do SELECT, no FROM (antes ou depois do nome da tabela)
 * ou em outro lugar */
interface Nivel {
    ponto: "colunas" | "tabela" | "depois" | "outro";
    /* As partes da coluna atual */
    coluna: ParteDoSql[];
}

/* Escrito como se todo SQL do arquivo fosse Senior 2: a opção fica fora do fonte, no cadastro da regra. O
 * SQL_DefinirComando fica de fora, porque tem o próprio interruptor (SQL_UsarSQLSenior2). */
function fora_do_senior2({ nos }: Fonte): Aviso[] {
    const avisos: Aviso[] = [];
    const avisar = ({ inicio, fim }: ParteDoSql, mensagem: string) =>
        avisos.push({ codigo: "sqlSenior2", mensagem: `SQL Senior 2: ${mensagem}`, inicio, fim });

    for (const sql of nos.sqls) {
        const partes = partes_da_expressao(sql);
        const niveis: Nivel[] = [{ ponto: "outro", coluna: [] }];
        for (let i = 0; i < partes.length; i++) {
            const parte = partes[i];
            const { valor } = parte;
            const nivel = niveis[niveis.length - 1];
            const abre = partes[i + 1]?.valor === "(";

            if (valor === "case") avisar(parte, "sem CASE. Decida com Se depois de ler a coluna");
            else if (valor === "join") avisar(parte, "sem JOIN. Separe as tabelas com vírgula e ligue no WHERE");
            else if (abre && FUNCOES_DO_BANCO.has(valor))
                avisar(parte, `"${valor.toUpperCase()}" é função do banco. Trate o valor na regra, depois de ler a coluna`);

            if (valor === "(") {
                if (nivel.ponto === "tabela" && partes[i + 1]?.valor === "select")
                    avisar(partes[i + 1], "sem SELECT dentro do FROM. Leve a condição para o WHERE");
                if (nivel.ponto === "tabela") nivel.ponto = "outro";
                niveis.push({ ponto: "outro", coluna: [] });
            } else if (valor === ")") {
                if (niveis.length > 1) niveis.pop();
                niveis[niveis.length - 1].coluna.push(parte);
            } else if (valor === "select") {
                nivel.ponto = "colunas";
                nivel.coluna = [];
            } else if (nivel.ponto === "colunas" && (valor === "," || valor === "from")) {
                const apelido = apelido_da_coluna(nivel.coluna);
                if (apelido) avisar(apelido, "sem apelido de coluna. Leia pelo nome da coluna: Cur_X.CodEmp");
                nivel.coluna = [];
                if (valor === "from") nivel.ponto = "tabela";
            } else if (nivel.ponto === "colunas") nivel.coluna.push(parte);
            else if (valor === "from" || valor === "join") nivel.ponto = "tabela";
            else if (nivel.ponto === "tabela") nivel.ponto = abre ? "outro" : "depois";
            else if (nivel.ponto === "depois") {
                if (valor === ",") nivel.ponto = "tabela";
                else if (FIM_DO_FROM.has(valor) || valor === "on" || valor === "set") nivel.ponto = "outro";
                else if (valor !== "as" && E_PALAVRA.test(valor) && !LIGA_TABELAS.has(valor))
                    avisar(parte, "sem apelido de tabela. Repita o nome dela");
            }
        }
    }
    return avisos;
}

/* O apelido que muda o nome da coluna: o que repete o nome dela funciona */
function apelido_da_coluna(coluna: ParteDoSql[]): ParteDoSql | undefined {
    if (coluna[0]?.valor === "top") return undefined;
    const apelido = achar_apelido(coluna);
    return apelido && coluna[coluna.length - 2].valor.split(".").pop() !== apelido.valor ? apelido : undefined;
}
