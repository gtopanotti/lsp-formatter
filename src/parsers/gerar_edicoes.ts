import { CaracterCasado } from "./Validador";

/* Troca de original[inicio..fim) por texto. Offsets, e não posições do VS Code, para o
 * scripts/corpus.js poder conferir as edições sem o editor. */
export interface Edicao {
    inicio: number;
    fim: number;
    texto: string;
}

/* Edições que levam do original ao formatado mexendo só no que mudou: o espaço entre dois
 * caracteres casados, a maiúscula de uma palavra-chave, um ";" a mais. O resto do documento fica
 * fora das edições, e é isso que faz o VS Code manter cursores, seleções e dobras no lugar.
 *
 * Vêm em ordem e sem sobreposição. Começam e terminam sempre ao lado de um caractere não branco
 * (ou na ponta do texto), então nenhuma corta um "\r\n" ao meio. */
export function gerar_edicoes(
    original: string,
    formatado: string,
    casados: CaracterCasado[]
): Edicao[] {
    const edicoes: Edicao[] = [];
    let ini_ori = 0;
    let ini_fmt = 0;

    const fechar_trecho = (fim_ori: number, fim_fmt: number) => {
        const texto = formatado.slice(ini_fmt, fim_fmt);
        if (original.slice(ini_ori, fim_ori) !== texto)
            edicoes.push({ inicio: ini_ori, fim: fim_ori, texto });
    };

    for (const [ori, fmt] of casados) {
        fechar_trecho(ori, fmt);
        // * O validador não diferencia maiúsculas. A troca de uma letra fica separada da do espaço ao
        // * lado: juntas, o cursor no meio de um "FIM" iria parar na linha de baixo (mover_offset)
        if (original[ori] !== formatado[fmt])
            edicoes.push({ inicio: ori, fim: ori + 1, texto: formatado[fmt] });
        ini_ori = ori + 1;
        ini_fmt = fmt + 1;
    }
    fechar_trecho(original.length, formatado.length);

    return edicoes;
}

/* Onde um offset do original vai parar depois das edições. Num trecho trocado, vai para o fim do
 * texto novo, ao lado do caractere que vem depois; no começo do trecho, fica ao lado do anterior. */
export function mover_offset(edicoes: Edicao[], offset: number): number {
    let deslocamento = 0;
    for (const { inicio, fim, texto } of edicoes) {
        if (offset < inicio || (offset === inicio && fim > inicio)) break;
        if (offset <= fim) return inicio + deslocamento + texto.length;
        deslocamento += texto.length - (fim - inicio);
    }
    return offset + deslocamento;
}
