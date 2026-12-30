import { Token } from "./tokens";

/* Texto entre aspas, comentário, palavra (com ":" na frente se for variável da regra) ou sinal */
const PARTES =
    /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|:?[\p{L}_][\p{L}\p{N}_$#.]*|[^\s\p{L}_]/gu;

/* As partes do SQL como escritas, na ordem */
export function separar_sql(sql: string): string[] {
    return sql.match(PARTES) ?? [];
}

/* Palavras que terminam a lista de tabelas do FROM */
export const FIM_DO_FROM = new Set([
    "where",
    "group",
    "order",
    "having",
    "union",
    "intersect",
    "minus",
    "except",
    "connect",
    "start",
    "for",
    "select",
]);

export interface ParteDoSql {
    /* Em minúsculas */
    valor: string;
    /* Offsets no fonte */
    inicio: number;
    fim: number;
}

/* A "\" que continua a linha, com o comentário que pode vir depois dela, ou a que protege um caractere */
const BARRA = /\\[^\S\r\n]*(?:@[^@\r\n]*@?[^\S\r\n]*)?(?=\r?\n)|\\(?=\S)/g;

/* O mesmo com a posição de cada parte, sem os comentários */
export function localizar_partes(texto: Token): ParteDoSql[] {
    const sql = texto.texto
        .slice(1, texto.aberto ? undefined : -1)
        // * Espaço no lugar, para as posições continuarem valendo
        .replace(BARRA, (barra) => " ".repeat(barra.length));
    const partes: ParteDoSql[] = [];
    for (const { 0: parte, index } of sql.matchAll(PARTES)) {
        if (parte.startsWith("--") || parte.startsWith("/*")) continue;
        const inicio = texto.inicio + 1 + (index as number);
        partes.push({ valor: parte.toLowerCase(), inicio, fim: inicio + parte.length });
    }
    return partes;
}
