import { Expressao } from "./arvore";
import { achar_nativa } from "./nativas";
import { NosDoFonte, nome_da_funcao } from "./nos_do_fonte";
import { Ocorrencia } from "./ocorrencias";
import { Token } from "./tokens";

/* O que acontece com a variável no lugar em que ela é usada:
 * - "recebe": atribuição, "nX++" ou parâmetro de saída;
 * - "talvez": argumento de função que não é do arquivo nem nativa, de método, ou de nativa cuja
 *   documentação não diz se o parâmetro é de saída;
 * - "objeto": o que vem antes do ".", como em "Cur_X.Achou" e "E140NFV.CodEmp";
 * - "solta": ":nome" num texto que não é o SQL de um cursor nem do ExecSql. No SQL_DefinirComando quem dá o
 *   valor é o SQL_DefinirInteiro(h, "nome", nX), e o nome pode não ser de variável;
 * - "le": o resto. */
export type Uso = "le" | "recebe" | "talvez" | "objeto" | "solta";

/* O uso de cada ocorrência de variável que não é declaração, pelo offset em que ela começa */
export type Usos = Map<number, Uso>;

export function classificar_usos(nos: NosDoFonte, ocorrencias: Ocorrencia[]): Usos {
    const usos: Usos = new Map();
    const marcar = (e: Expressao, uso: Uso) => {
        const nome = nome_da_variavel(e);
        if (nome) usos.set(nome.inicio, uso);
    };

    for (const { objeto } of nos.membros) marcar(objeto, "objeto");
    for (const { alvo } of nos.atribuicoes) marcar(alvo, "recebe");
    for (const { operando } of nos.incrementos) marcar(operando, "recebe");
    const do_arquivo = saidas_das_funcoes(ocorrencias);
    for (const chamada of nos.chamadas) {
        const nome = nome_da_funcao(chamada);
        const saidas = nome === undefined ? undefined : do_arquivo.get(nome) ?? saidas_da_nativa(nome);
        chamada.argumentos.forEach((argumento, i) => {
            const saida = saidas?.[i];
            if (saida !== false) marcar(argumento, saida ? "recebe" : "talvez");
        });
    }

    let i = 0;
    const { sqls } = nos;
    for (const o of ocorrencias) {
        if (o.especie !== "variavel" || o.papel !== "uso") continue;
        while (i < sqls.length && sqls[i].fim <= o.inicio) i++;
        if (o.no_texto) usos.set(o.inicio, i < sqls.length && sqls[i].inicio <= o.inicio ? "le" : "solta");
        else if (!usos.has(o.inicio)) usos.set(o.inicio, "le");
    }
    return usos;
}

/* A variável em "nX" e em "nX[1]" */
export function nome_da_variavel(e: Expressao): Token | undefined {
    while (e.tipo === "indice") e = e.objeto;
    return e.tipo === "nome" ? e.token : undefined;
}

/* Por parâmetro: true se é de saída, undefined se não se sabe */
type Saidas = (boolean | undefined)[];

function saidas_das_funcoes(ocorrencias: Ocorrencia[]): Map<string, Saidas> {
    const saidas = new Map<string, Saidas>();
    for (const { especie, valor, declarada } of ocorrencias)
        if (especie === "funcao" && declarada?.tipo === "assinatura")
            saidas.set(valor, declarada.parametros?.variaveis.map((v) => v.end !== undefined) ?? []);
    return saidas;
}

function saidas_da_nativa(nome: string): Saidas | undefined {
    return achar_nativa(nome)?.parametros?.map(({ direcao }) => direcao && direcao === "saida");
}
