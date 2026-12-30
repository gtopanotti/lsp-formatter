import { Expressao, e_no, percorrer } from "./arvore";
import { Token, conteudo_do_texto } from "./tokens";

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

/* As partes de um SQL que pode ser montado com "+". O que não está num texto vira uma parte "?". */
export function partes_da_expressao(sql: Expressao): ParteDoSql[] {
    const partes: ParteDoSql[] = [];
    percorrer(sql, (e) => {
        if (e_no(e)) return;
        if (e.tipo === "texto") partes.push(...localizar_partes(e));
        else if (e.tipo === "nome") partes.push({ valor: "?", inicio: e.inicio, fim: e.fim });
    });
    return partes;
}

/* O SQL que está nos textos da expressão, sem o que vem de variável */
export function texto_do_sql(sql: Expressao): string {
    const textos: string[] = [];
    percorrer(sql, (e) => {
        if (!e_no(e) && e.tipo === "texto") textos.push(conteudo_do_texto(e));
    });
    return textos.join(" ");
}
