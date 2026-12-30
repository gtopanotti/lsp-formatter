import { COMECO_DE_COMANDO } from "./analisar";
import { localizar } from "./posicao";
import { Token } from "./tokens";

export interface ChamadaAberta {
    funcao: Token;
    /* Em qual parâmetro o cursor está, a partir de 0 */
    parametro: number;
    /* "Funcao X(" ou "Definir Funcao X(": não é chamada, são os parâmetros sendo declarados */
    declaracao: boolean;
}

/* A chamada em cujos parênteses o cursor está, a mais de dentro. Anda pelos tokens para trás, e não pela
 * árvore, porque a chamada que interessa é a que ainda está sendo digitada: sem o ")", com o resto do
 * comando faltando ou com o comando de baixo colado nela. */
export function achar_chamada(tokens: Token[], offset: number): ChamadaAberta | undefined {
    const { indice, lugar } = localizar(tokens, offset);
    // * A palavra em que o cursor encosta não conta: "sE" pode virar "sErro", e ainda não é um "Se"
    const { tipo, fim } = tokens[indice];
    const inteiro = fim <= offset && lugar === "codigo" && tipo !== "nome" && tipo !== "reservada";
    let parametro = 0;
    /* Parênteses e colchetes que abrem e fecham antes do cursor */
    let fechados = 0;
    for (let i = inteiro ? indice : indice - 1; i >= 0; i--) {
        const tok = tokens[i];
        const anterior: Token | undefined = tokens[i - 1];
        switch (tok.valor) {
            case ")":
            case "]":
                fechados++;
                continue;
            case "(":
            case "[":
                if (fechados) {
                    fechados--;
                    continue;
                }
                if (tok.valor === "(" && anterior?.tipo === "nome") {
                    const antes_do_nome = tokens[i - 2]?.valor;
                    // * Método: "Cur_X.AbrirCursor("
                    if (antes_do_nome === ".") return undefined;
                    return { funcao: anterior, parametro, declaracao: antes_do_nome === "funcao" };
                }
                // * Só agrupa: as vírgulas que contam são as de fora
                parametro = 0;
                continue;
            case ",":
                if (!fechados) parametro++;
                continue;
            case ";":
            case "{":
            case "}":
                return undefined;
        }
        // * O comando anterior acabou, mesmo sem o ";". Depois de "." é nome de campo ("Cur_X.Fim").
        if (tok.tipo === "reservada" && COMECO_DE_COMANDO.has(tok.valor) && anterior?.valor !== ".") return undefined;
        if (tok.tipo === "nome" && comeca_atribuicao(tokens, i)) return undefined;
    }
    return undefined;
}

/* "nome =" ou "nome.campo =" no começo da linha é outro comando, como no analisar.ts */
function comeca_atribuicao(tokens: Token[], i: number): boolean {
    if (!tokens[i].antes.some((e) => e.texto.includes("\n"))) return false;
    i++;
    while (tokens[i]?.valor === "." && tokens[i + 1]?.tipo !== "fim_texto") i += 2;
    return tokens[i]?.valor === "=";
}
