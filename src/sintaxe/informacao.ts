import { Arvore } from "./arvore";
import { FuncaoConhecida, achar_funcao, escrever_parametro, ler_parametro } from "./funcoes";
import { Trecho, achar_ocorrencias } from "./ocorrencias";
import { dimensoes_legiveis } from "./simbolos";

/* O que mostrar ao passar o mouse num nome */
export interface Informacao {
    origem: Trecho;
    funcao?: FuncaoConhecida;
    /* Variável, cursor ou parâmetro, como foi declarado: "Definir Alfa aNome[10]". Regra real chega a
     * declarar a mesma variável de dois jeitos. */
    declaracoes: string[];
}

/* A função, a variável ou o cursor cujo nome está no offset, inclusive como ":variavel" no SQL. Não há o
 * que mostrar em comentário, no resto dos textos, em coluna de cursor e em variável sem "Definir". */
export function achar_informacao(texto: string, arvore: Arvore, offset: number): Informacao | undefined {
    // * Encostado no fim do nome ainda conta, mas não se ali já começa um comentário
    if (/^(?:@|\/\*)/.test(texto.slice(offset, offset + 2))) return undefined;
    const achadas = achar_ocorrencias(arvore, offset);
    if (!achadas) return undefined;

    const { inicio, fim, especie, valor } = achadas.origem;
    const origem = { inicio, fim };
    if (especie === "funcao") {
        const funcao = achar_funcao(texto, achadas.todas, valor);
        return funcao && { origem, funcao, declaracoes: [] };
    }

    const declaracoes = achadas.todas.flatMap(({ papel, declarada }) => {
        if (declarada?.tipo !== "variavel") return [];
        const variavel = escrever_parametro(ler_parametro(declarada)) + dimensoes_legiveis(texto, declarada);
        return [papel === "parametro" ? variavel : "Definir " + variavel];
    });
    return declaracoes.length ? { origem, declaracoes: [...new Set(declaracoes)] } : undefined;
}
