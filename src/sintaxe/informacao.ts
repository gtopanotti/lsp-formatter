import { Arvore } from "./arvore";
import { FuncaoConhecida, achar_funcao, escrever_parametro, ler_parametro } from "./funcoes";
import { Trecho, achar_ocorrencias } from "./ocorrencias";
import { achar_campo } from "./membros";
import { dimensoes_legiveis } from "./simbolos";

/* O que mostrar ao passar o mouse num nome */
export interface Informacao {
    origem: Trecho;
    funcao?: FuncaoConhecida;
    /* O nome, em minúsculas, da função que não é nativa nem está neste fonte: pode estar em outro arquivo */
    de_fora?: string;
    /* Variável, cursor ou parâmetro, como foi declarado: "Definir Alfa aNome[10]". Regra real chega a
     * declarar a mesma variável de dois jeitos. No campo de lista ou de tabela, o tipo; na coluna de
     * cursor, o SELECT dela. */
    declaracoes: string[];
}

/* A função, a variável ou o cursor cujo nome está no offset, inclusive como ":variavel" no SQL. Não há o
 * que mostrar em comentário, no resto dos textos e em variável sem "Definir". */
export function achar_informacao(texto: string, arvore: Arvore, offset: number): Informacao | undefined {
    // * Encostado no fim do nome ainda conta, mas não se ali já começa um comentário
    if (/^(?:@|\/\*)/.test(texto.slice(offset, offset + 2))) return undefined;
    const achadas = achar_ocorrencias(arvore, offset);
    if (!achadas) {
        const campo = achar_campo(texto, arvore, offset);
        return campo && { origem: { inicio: campo.nome.inicio, fim: campo.nome.fim }, declaracoes: [campo.origem] };
    }

    const { inicio, fim, especie, valor } = achadas.origem;
    const origem = { inicio, fim };
    if (especie === "funcao") {
        const funcao = achar_funcao(texto, achadas.todas, valor);
        return { origem, funcao, de_fora: funcao ? undefined : valor, declaracoes: [] };
    }

    const declaracoes = achadas.todas.flatMap(({ papel, declarada }) => {
        if (declarada?.tipo !== "variavel") return [];
        const variavel = escrever_parametro(ler_parametro(declarada)) + dimensoes_legiveis(texto, declarada);
        return [papel === "parametro" ? variavel : "Definir " + variavel];
    });
    return declaracoes.length ? { origem, declaracoes: [...new Set(declaracoes)] } : undefined;
}
