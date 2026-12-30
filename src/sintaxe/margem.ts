/* A margem é o espaço que vem antes de todas as linhas de um trecho formatado. O documento inteiro não tem. */

/* A largura da margem na tela */
export function colunas(margem: string, tamanho_tab: number): number {
    let coluna = 0;
    for (const ch of margem) coluna += ch === "\t" ? tamanho_tab - (coluna % tamanho_tab) : 1;
    return coluna;
}

/* Um nível de indentação dentro da margem. Depois de espaços, a tabulação só completaria a coluna. */
export function nivel_a_mais(margem: string, tamanho_tab: number): string {
    return margem.includes(" ") ? " ".repeat(tamanho_tab) : "\t";
}

const LARGURA_MINIMA = 100;

/* Completa as linhas de um texto até a mesma largura, um múltiplo da tabulação, e põe a "\" em todas menos na última */
export function alinhar_barras(linhas: string[], tamanho_tab: number): string[] {
    if (linhas.length < 2) return linhas;
    const maior = linhas.reduce((n, linha) => Math.max(n, linha.length), LARGURA_MINIMA);
    const largura = Math.ceil(maior / tamanho_tab) * tamanho_tab;
    return linhas.map((linha, i) => (i < linhas.length - 1 ? linha.padEnd(largura) + "\\" : linha));
}
