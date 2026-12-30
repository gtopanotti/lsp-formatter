import { Arvore } from "./arvore";
import { Trecho } from "./ocorrencias";

/* Um aviso para o editor sublinhar */
export interface Problema extends Trecho {
    /* De onde veio: "sintaxe" ou, nas regras da linguagem, o nome da regra */
    codigo: string;
    mensagem: string;
}

/* Tudo o que há para avisar num fonte. Regra nova da linguagem entra aqui, com o código dela: o
 * editor mostra o que vier na lista. */
export function listar_problemas(texto: string, arvore: Arvore): Problema[] {
    return arvore.erros.map((e) => ({
        codigo: "sintaxe",
        mensagem: e.mensagem,
        ...trecho_visivel(texto, e),
    }));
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
