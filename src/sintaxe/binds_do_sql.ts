import { Arvore, Assinatura, Chamada, Expressao, No, e_no, percorrer } from "./arvore";
import { achar_nativa } from "./nativas";
import { nome_da_funcao } from "./nos_do_fonte";
import { Ocorrencia, onde_foi_declarada } from "./ocorrencias";
import { conteudo_do_texto } from "./tokens";
import { nome_da_variavel } from "./usos";

/* O que um ":nome" escrito num texto é de verdade, quando não é (ou pode não ser) a variável:
 * - "parametro": está no SQL de um SQL_DefinirComando(h, ...) e quem dá o valor é o
 *   SQL_DefinirInteiro(h, "nome", ...). Sem ele, o ERP procura a variável, como no SQL do cursor;
 * - "fora_do_sql": o texto não vai para SQL nenhum, como o de uma mensagem ou o "x:true" de um JSON;
 * - "incerto": o texto vai para outro arquivo, ou para dois SQLs que o leriam de jeitos diferentes. */
export type BindEspecial = "parametro" | "fora_do_sql" | "incerto";

/* Para onde vai o valor de uma expressão */
type Destino =
    | { tipo: "sql"; onde: number }
    | { tipo: "comando"; comando: Chamada }
    | { tipo: "variavel"; nome: string }
    /* Outro arquivo, método ou nativa que monta SQL de um jeito que não se conhece */
    | { tipo: "desconhecido" }
    | { tipo: "nenhum" };

const NENHUM: Destino = { tipo: "nenhum" };
const DESCONHECIDO: Destino = { tipo: "desconhecido" };

/* A macro que põe o texto da variável no SQL: "WHERE __Inserir(:aFiltro)" */
const INSERIR = /__inserir\s*\(\s*:$/i;

const PALAVRA_DO_SQL = /\b(?:select|insert|update|delete|from|where|and|or|set|values)\b/i;

/* Os ":nome" das ocorrências que não são simplesmente a variável, pelo offset em que o nome começa. O
 * caminho do texto até o SQL é seguido pelo nome das variáveis, no arquivo inteiro e sem olhar o escopo:
 * no pior caso sobra destino, e o ":nome" fica "incerto". */
export function classificar_binds(texto: string, arvore: Arvore, ocorrencias: Ocorrencia[]): Map<number, BindEspecial> {
    const especiais = new Map<number, BindEspecial>();
    const binds = ocorrencias.filter((o) => o.no_texto);
    if (!binds.length) return especiais;

    const { dos_textos, das_variaveis, chamadas, funcoes } = ler_destinos(arvore, ocorrencias);
    const dos_binds = binds.map(({ inicio }) => texto_em(dos_textos, inicio));
    // * O texto da variável entra no SQL em que está a macro
    binds.forEach(({ inicio, valor }, i) => {
        const sql = dos_binds[i];
        if (sql && INSERIR.test(texto.slice(Math.max(sql.inicio, inicio - 50), inicio)))
            mandar(das_variaveis, valor, sql.destinos);
    });

    const parametros = ler_parametros(chamadas);
    const declaradas = new Map<string, Ocorrencia[]>();
    for (const o of ocorrencias)
        if (o.especie === "variavel" && o.papel !== "uso") mandar(declaradas, o.valor, [o]);
    const escopo_de = (offset: number) => funcoes.filter((f) => f.inicio <= offset && offset < f.fim).pop();

    /* Seguindo de variável em variável, até onde o texto é usado */
    const seguir = (destinos: Destino[]): Destino[] => {
        const finais: Destino[] = [];
        const vistas = new Set<string>();
        const fila = [...destinos];
        for (let d = fila.pop(); d; d = fila.pop()) {
            if (d.tipo !== "variavel") finais.push(d);
            else if (!vistas.has(d.nome)) {
                vistas.add(d.nome);
                // * Montado aqui e não usado aqui: quem usa é outro arquivo
                fila.push(...(das_variaveis.get(d.nome) ?? [DESCONHECIDO]));
            }
        }
        return finais;
    };

    const classificar = (o: Ocorrencia, { inicio, fim, destinos }: TextoComDestino): BindEspecial | undefined => {
        const finais = seguir(destinos);
        if (finais.some((d) => d.tipo === "desconhecido")) return "incerto";
        const comandos = finais.flatMap((d) => (d.tipo === "comando" ? [d.comando] : []));
        const sqls = finais.flatMap((d) => (d.tipo === "sql" ? [d.onde] : []));
        // * SQL que aqui só vai para um log: quem o executa é outro arquivo
        if (!comandos.length && !sqls.length)
            return PALAVRA_DO_SQL.test(texto.slice(inicio, fim)) ? "incerto" : "fora_do_sql";

        if (parametros.nomes.has(o.valor) && comandos.length) {
            // * A mesma variável (aSql) costuma montar vários comandos: vale o primeiro abaixo do texto
            comandos.sort((a, b) => a.inicio - b.inicio);
            const comando = comandos.find((c) => c.fim > o.inicio) ?? comandos[0];
            return !sqls.length && parametros.da_chamada(comando).has(o.valor) ? "parametro" : "incerto";
        }

        // * Texto montado numa função e executado em outra: lá, o mesmo nome pode ser outra variável
        const do_nome = declaradas.get(o.valor) ?? [];
        const dono = onde_foi_declarada(o, do_nome);
        const executado = [...sqls, ...comandos.map((c) => c.inicio)];
        const mesma = executado.every(
            (inicio) =>
                onde_foi_declarada({ especie: "variavel", escopo: escopo_de(inicio), inicio }, do_nome) === dono
        );
        return mesma ? undefined : "incerto";
    };

    binds.forEach((o, i) => {
        const sql = dos_binds[i];
        const especial = sql ? classificar(o, sql) : "fora_do_sql";
        if (especial) especiais.set(o.inicio, especial);
    });
    return especiais;
}

function mandar<T>(mapa: Map<string, T[]>, nome: string, itens: T[]) {
    const lista = mapa.get(nome);
    if (lista) lista.push(...itens);
    else mapa.set(nome, [...itens]);
}

interface TextoComDestino {
    inicio: number;
    fim: number;
    destinos: Destino[];
}

/* O texto em que o offset está, ou undefined se ele não vai para lugar nenhum. Em ordem e sem se cruzar. */
function texto_em(textos: TextoComDestino[], offset: number): TextoComDestino | undefined {
    let de = 0;
    for (let ate = textos.length; de < ate; ) {
        const meio = (de + ate) >> 1;
        if (textos[meio].fim <= offset) de = meio + 1;
        else ate = meio;
    }
    return textos[de]?.inicio <= offset ? textos[de] : undefined;
}

/* Para onde vai cada texto e cada variável do fonte */
function ler_destinos(arvore: Arvore, ocorrencias: Ocorrencia[]) {
    const dos_textos: TextoComDestino[] = [];
    const das_variaveis = new Map<string, Destino[]>();
    const chamadas: Chamada[] = [];
    const funcoes: No[] = [];
    const assinaturas = new Map<string, Assinatura>();
    for (const { especie, valor, declarada } of ocorrencias)
        if (especie === "funcao" && declarada?.tipo === "assinatura") assinaturas.set(valor, declarada);

    /* As parcelas de "a + (b + c)" vão todas para o mesmo lugar */
    const anotar = (e: Expressao | undefined, destinos: Destino[]) => {
        const fila = [e];
        while (fila.length) {
            const parte = fila.pop();
            if (parte?.tipo === "binaria") fila.push(parte.esquerda, parte.direita);
            else if (parte?.tipo === "parenteses") fila.push(parte.expressao);
            else if (parte?.tipo === "literal" && parte.token.tipo === "texto")
                dos_textos.push({ inicio: parte.inicio, fim: parte.fim, destinos });
            else if (parte) {
                const variavel = nome_da_variavel(parte);
                if (variavel) mandar(das_variaveis, variavel.valor, destinos);
            }
        }
    };

    percorrer(arvore.programa, (e) => {
        if (!e_no(e)) return;
        if (e.tipo === "funcao") funcoes.push(e);
        else if (e.tipo === "cursor_sql" || e.tipo === "execsql") anotar(e.sql, [{ tipo: "sql", onde: e.inicio }]);
        else if (e.tipo === "atribuicao") {
            const alvo = nome_da_variavel(e.alvo);
            anotar(e.valor, [alvo ? { tipo: "variavel", nome: alvo.valor } : DESCONHECIDO]);
        } else if (e.tipo === "chamada") {
            chamadas.push(e);
            const parametros = assinaturas.get(nome_da_funcao(e) ?? "")?.parametros?.variaveis;
            e.argumentos.forEach((argumento, i) => {
                anotar(argumento, destinos_do_argumento(e, i, assinaturas));
                // * No parâmetro "End", o texto sai da função para a variável de quem chamou
                const { end, nome } = parametros?.[i] ?? {};
                const saida = end && nome_da_variavel(argumento);
                if (saida && nome) mandar(das_variaveis, nome.valor, [{ tipo: "variavel", nome: saida.valor }]);
            });
        }
    });

    dos_textos.sort((a, b) => a.inicio - b.inicio);
    return { dos_textos, das_variaveis, chamadas, funcoes };
}

function destinos_do_argumento(chamada: Chamada, i: number, assinaturas: Map<string, Assinatura>): Destino[] {
    const funcao = nome_da_funcao(chamada);
    if (funcao === undefined) return [DESCONHECIDO];
    if (funcao === "execsqlex") return [i ? NENHUM : { tipo: "sql", onde: chamada.inicio }];
    if (funcao === "sql_definircomando") return [i === 1 ? { tipo: "comando", comando: chamada } : NENHUM];
    if (funcao.startsWith("sql_")) return [NENHUM];

    const assinatura = assinaturas.get(funcao);
    if (assinatura) {
        const parametro = assinatura.parametros?.variaveis[i]?.nome;
        return [parametro ? { tipo: "variavel", nome: parametro.valor } : DESCONHECIDO];
    }
    const nativa = achar_nativa(funcao);
    if (!nativa || funcao.includes("sql")) return [DESCONHECIDO];
    // * "Concatena(aSql, aFiltro, aFim, aTudo)": o texto continua na variável de saída
    const saidas = chamada.argumentos.flatMap((argumento, j): Destino[] => {
        const variavel = nativa.parametros?.[j]?.direcao !== "entrada" && nome_da_variavel(argumento);
        return j !== i && variavel ? [{ tipo: "variavel", nome: variavel.valor }] : [];
    });
    return [NENHUM, ...saidas];
}

/* Os nomes ligados por "SQL_DefinirInteiro(h, "nome", ...)" e parecidos */
function ler_parametros(chamadas: Chamada[]) {
    const nomes = new Set<string>();
    const comandos: Chamada[] = [];
    const ligacoes: { inicio: number; objeto: string; nome: string }[] = [];
    for (const chamada of chamadas) {
        const funcao = nome_da_funcao(chamada);
        if (!funcao?.startsWith("sql_definir")) continue;
        if (funcao === "sql_definircomando") {
            comandos.push(chamada);
            continue;
        }
        const nome = chamada.argumentos[1];
        if (nome?.tipo !== "literal") continue;
        const valor = conteudo_do_texto(nome.token).trim().toLowerCase();
        nomes.add(valor);
        ligacoes.push({ inicio: chamada.inicio, objeto: objeto_da(chamada), nome: valor });
    }

    /* Os do comando: do mesmo objeto, dali até o próximo SQL_DefinirComando dele */
    const da_chamada = (comando: Chamada): Set<string> => {
        const objeto = objeto_da(comando);
        const seguinte = comandos.find((c) => c.inicio > comando.inicio && objeto_da(c) === objeto);
        const ate = seguinte?.inicio ?? Infinity;
        return new Set(
            ligacoes
                .filter((l) => l.objeto === objeto && l.inicio > comando.inicio && l.inicio < ate)
                .map((l) => l.nome)
        );
    };
    return { nomes, da_chamada };
}

function objeto_da({ argumentos }: Chamada): string {
    return (argumentos[0] && nome_da_variavel(argumentos[0])?.valor) ?? "";
}
