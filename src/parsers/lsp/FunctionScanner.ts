import { InputStream } from "../InputStream";
import { LSPToken, LSPTokenStream } from "./LSPTokenStream";

/* Função implementada no fonte, com offsets (índices no texto) para montar a
 * estrutura do código. Não depende do vscode para poder ser testada isolada. */
export interface LSPFunctionSymbol {
    name: string;
    /* Parâmetros como escritos, com espaços normalizados: "(Numero pVal, Alfa End aRet)" */
    params: string;
    /* Do "Funcao" até o fim do bloco ("}" ou "Fim", e o ";" se houver) */
    start: number;
    end: number;
    /* Só o nome da função */
    nameStart: number;
    nameEnd: number;
}

interface PosToken extends LSPToken {
    start: number;
    end: number;
}

/* Usa o tokenizer do formatador em vez do parser: o parser aborta no primeiro
 * erro de sintaxe e a estrutura sumiria enquanto o código está sendo digitado. */
function tokenize(text: string): PosToken[] {
    const input = new InputStream(text);
    const stream = new LSPTokenStream(input);
    const tokens: PosToken[] = [];

    while (!input.eof()) {
        const start = input.pos;
        let tok: LSPToken;
        try {
            tok = stream.read_next();
        } catch {
            // * Caractere que o tokenizer não reconhece: ignora e segue
            input.next();
            continue;
        }
        if (!tok) break;
        if (tok.type == "empty" || tok.type == "comment@" || tok.type == "comment/")
            continue;
        tokens.push({ ...tok, start, end: input.pos });
    }
    return tokens;
}

function is_word(tok: PosToken, word: string) {
    return (
        tok &&
        (tok.type == "kw" || tok.type == "var_type") &&
        String(tok.value).toLowerCase() == word
    );
}

function is_punc(tok: PosToken, ch: string) {
    return tok && tok.type == "punc" && tok.value == ch;
}

/* Abre/fecha bloco. "Inicio"/"Fim" logo após "." são nomes de campo, não bloco. */
function block_delta(tokens: PosToken[], i: number) {
    const tok = tokens[i];
    if (is_punc(tok, "{")) return 1;
    if (is_punc(tok, "}")) return -1;
    if (is_punc(tokens[i - 1], ".")) return 0;
    if (is_word(tok, "inicio")) return 1;
    if (is_word(tok, "fim")) return -1;
    return 0;
}

export function scan_functions(text: string): LSPFunctionSymbol[] {
    const tokens = tokenize(text);
    const result: LSPFunctionSymbol[] = [];

    let i = 0;
    while (i < tokens.length) {
        const tok = tokens[i];

        // * "Definir Funcao X(...);" é só a declaração; entra na estrutura a implementação
        if (!is_word(tok, "funcao") || is_word(tokens[i - 1], "definir")) {
            i++;
            continue;
        }

        const name = tokens[i + 1];
        if (!name || name.type != "var") {
            i++;
            continue;
        }

        // * Parâmetros: do "(" até o ")" correspondente
        let j = i + 2;
        let params = "";
        if (is_punc(tokens[j], "(")) {
            let depth = 0;
            const paramsStart = tokens[j].start;
            let paramsEnd = text.length;
            for (; j < tokens.length; j++) {
                if (is_punc(tokens[j], "(")) depth++;
                else if (is_punc(tokens[j], ")") && --depth == 0) {
                    paramsEnd = tokens[j].end;
                    j++;
                    break;
                }
            }
            params = text
                .substring(paramsStart, paramsEnd)
                .replace(/\s+/g, " ")
                .replace(/\(\s/, "(")
                .replace(/\s\)$/, ")");
        }

        if (is_punc(tokens[j], ";")) j++;

        // * Corpo: "{ ... }" ou "Inicio ... Fim", com blocos aninhados
        let end = tokens[j - 1].end;
        if (block_delta(tokens, j) == 1) {
            let depth = 0;
            end = text.length;
            for (; j < tokens.length; j++) {
                depth += block_delta(tokens, j);
                if (depth == 0) {
                    end = tokens[j].end;
                    if (is_punc(tokens[j + 1], ";")) end = tokens[++j].end;
                    j++;
                    break;
                }
            }
        }

        result.push({
            name: String(name.value),
            params,
            start: tok.start,
            end,
            nameStart: name.start,
            nameEnd: name.end,
        });
        i = Math.max(j, i + 1);
    }
    return result;
}
