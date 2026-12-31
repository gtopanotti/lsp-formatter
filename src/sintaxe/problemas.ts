import { Arvore, Conserto } from "./arvore";
import { listar_avisos } from "./avisos";
import { Trecho } from "./ocorrencias";
import { RegrasLigadas } from "./regras";

/* Um aviso para o editor sublinhar */
export interface Problema extends Trecho {
    /* De onde veio: "sintaxe" ou, nos avisos das regras da linguagem, o nome da regra */
    codigo: string;
    mensagem: string;
    /* Não é erro: o editor mostra como informação */
    sugestao?: true;
    /* Só vale se nenhum outro arquivo próximo implementar esta função (ver Aviso, em regras.ts) */
    funcao_de_fora?: string;
    /* Para a lâmpada (correcoes.ts) */
    conserto?: Conserto;
}

/* Tudo o que há para avisar num fonte: os erros de sintaxe e, depois deles, os avisos das regras da
 * linguagem (regras.ts). O editor mostra o que vier na lista. */
export function listar_problemas(texto: string, arvore: Arvore, ligadas?: RegrasLigadas): Problema[] {
    const erros = arvore.erros.map((e) => ({ codigo: "sintaxe", ...e }));
    return [...erros, ...listar_avisos(texto, arvore, ligadas)].map((p) => ({ ...p, ...trecho_visivel(texto, p) }));
}

const ULTIMA_PALAVRA_OU_SINAL = /(?:[\p{L}\p{N}_]+|\S)$/u;

/* O que sublinhar. Quando falta algo, o lugar é um ponto entre dois caracteres, que quase não
 * aparece: fica a palavra ou o sinal logo antes dele. O que tem várias linhas (comentário sem
 * fechar vai até o fim do arquivo) fica só com a primeira. */
function trecho_visivel(texto: string, { inicio, fim }: Trecho): Trecho {
    if (fim > inicio) {
        const quebra = texto.slice(inicio, fim).search(/[\r\n]/);
        return { inicio, fim: quebra < 0 ? fim : inicio + quebra };
    }
    const comeco_da_linha = inicio ? texto.lastIndexOf("\n", inicio - 1) + 1 : 0;
    const antes = texto.slice(comeco_da_linha, inicio).trimEnd();
    const achado = ULTIMA_PALAVRA_OU_SINAL.exec(antes);
    // * Linha em branco no meio de um SQL: o VS Code alarga a faixa vazia ao desenhar
    if (!achado) return { inicio, fim };
    return { inicio: comeco_da_linha + achado.index, fim: comeco_da_linha + antes.length };
}
