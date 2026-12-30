import { Expressao, e_no, percorrer } from "./arvore";
import { nome_da_funcao } from "./nos_do_fonte";
import { Trecho } from "./ocorrencias";
import { FIM_DO_FROM, ParteDoSql, localizar_partes } from "./partes_do_sql";
import { Aviso, Fonte, Regra } from "./regras";

/* cursorSemFechar, colunasDoCursor e sqlSenior2 */
export function avisar_sql(fonte: Fonte, ligada: (regra: Regra) => boolean): Aviso[] {
    return [
        ...(ligada("cursorSemFechar") ? cursores_sem_fechar(fonte) : []),
        ...(ligada("colunasDoCursor") ? colunas_diferentes(fonte) : []),
        ...(ligada("sqlSenior2") ? fora_do_senior2(fonte) : []),
    ];
}

/* Basta um fechamento em qualquer lugar do arquivo, porque ele pode estar em outra função ou em outro
 * caminho. Cursor sem "Definir" aqui é de outro arquivo, e quem fecha pode ser ele. */
function cursores_sem_fechar({ ocorrencias, nos }: Fonte): Aviso[] {
    const definidos = new Set(ocorrencias.filter((o) => o.papel === "declaracao").map((o) => o.valor));
    const abertos = new Map<string, Trecho & { fechar: string }>();
    const fechados = new Set<string>();
    for (const chamada of nos.chamadas) {
        const { funcao, argumentos, inicio, fim } = chamada;
        const objeto = funcao.tipo === "membro" ? funcao.objeto : argumentos[0];
        if (objeto?.tipo !== "nome") continue;
        const { valor, texto: nome } = objeto.token;
        const comando = funcao.tipo === "membro" ? funcao.nome?.valor : nome_da_funcao(chamada);
        if (comando === "abrircursor" || comando === "sql_abrircursor") {
            const fechar = comando === "abrircursor" ? `${nome}.FecharCursor();` : `SQL_FecharCursor(${nome});`;
            if (!abertos.has(valor)) abertos.set(valor, { inicio, fim, fechar });
        } else if (comando === "fecharcursor" || comando === "sql_fecharcursor" || comando === "sql_destruir")
            fechados.add(valor);
    }

    const avisos: Aviso[] = [];
    for (const [valor, { inicio, fim, fechar }] of abertos)
        if (definidos.has(valor) && !fechados.has(valor))
            avisos.push({
                codigo: "cursorSemFechar",
                mensagem: `Cursor aberto e nunca fechado neste arquivo: falta "${fechar}" depois de usar os dados`,
                inicio,
                fim,
            });
    return avisos;
}

/* Um aviso por cursor, no primeiro SELECT com outra quantidade de colunas */
function colunas_diferentes({ texto, nos }: Fonte): Aviso[] {
    const primeiros = new Map<string, { colunas: number; linha: number }>();
    const avisados = new Set<string>();
    const avisos: Aviso[] = [];
    for (const { alvo, sql, inicio } of nos.cursores) {
        if (alvo.objeto.tipo !== "nome") continue;
        const { valor } = alvo.objeto.token;
        const colunas = contar_colunas(partes_da_expressao(sql));
        if (!colunas || avisados.has(valor)) continue;
        const primeiro = primeiros.get(valor);
        if (!primeiro) primeiros.set(valor, { colunas, linha: texto.slice(0, inicio).split("\n").length });
        else if (primeiro.colunas !== colunas) {
            avisados.add(valor);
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

/* O que não está num texto (SQL montado com variável) vira uma parte "?" */
function partes_da_expressao(sql: Expressao): ParteDoSql[] {
    const partes: ParteDoSql[] = [];
    percorrer(sql, (e) => {
        if (e_no(e)) return;
        if (e.tipo === "texto") partes.push(...localizar_partes(e));
        else if (e.tipo === "nome") partes.push({ valor: "?", inicio: e.inicio, fim: e.fim });
    });
    return partes;
}

/* Antes do "*" que traz todas as colunas ("SELECT *", "T.*", "TOP 1 *"); depois de outra coisa é conta */
const ANTES_DE_TODAS = /^(?:select|distinct|all|,|\d)$|\.$/;

/* As colunas do primeiro SELECT, ou undefined se não der para saber: "*" ou pedaço montado com variável */
function contar_colunas(partes: ParteDoSql[]): number | undefined {
    if (partes[0]?.valor !== "select") return undefined;
    let nivel = 0;
    let colunas = 1;
    for (let i = 1; i < partes.length; i++) {
        const { valor } = partes[i];
        if (valor === "?") return undefined;
        if (valor === "(") nivel++;
        else if (valor === ")") nivel--;
        else if (nivel) continue;
        else if (valor === "from") return colunas;
        else if (valor === ",") colunas++;
        else if (valor === "*" && ANTES_DE_TODAS.test(partes[i - 1].valor)) return undefined;
    }
    return undefined;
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

/* Antes da última palavra de uma coluna, o que não faz dela um apelido */
const ANTES_DA_COLUNA = new Set(["distinct", "all", "and", "or", "not", "when", "then", "else", "in", "is", "like"]);

const E_PALAVRA = /^[\p{L}_]/u;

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

/* Em "T.CodEmp Emp" e "T.CodEmp AS Emp", o "Emp". O que repete o nome da coluna funciona. */
function apelido_da_coluna(coluna: ParteDoSql[]): ParteDoSql | undefined {
    const [antes, ultima] = coluna.slice(-2);
    if (!ultima || !E_PALAVRA.test(ultima.valor) || ultima.valor === "end" || coluna[0].valor === "top") return undefined;
    if (antes.valor.split(".").pop() === ultima.valor) return undefined;
    return /^[\p{L}\p{N}_)'?]/u.test(antes.valor) && !ANTES_DA_COLUNA.has(antes.valor) ? ultima : undefined;
}
