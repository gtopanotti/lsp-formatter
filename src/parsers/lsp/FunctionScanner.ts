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
    return functions_of(text, tokenize(text));
}

function functions_of(text: string, tokens: PosToken[]): LSPFunctionSymbol[] {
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

export interface LSPOffsetRange {
    start: number;
    end: number;
}

export interface LSPFunctionDefinition {
    /* Nome da função na posição consultada */
    origin: LSPOffsetRange;
    /* Implementações com esse nome; sem nenhuma no fonte, os "Definir Funcao" */
    targets: { range: LSPOffsetRange; name: LSPOffsetRange }[];
}

/* Definição da função cujo nome está no offset: numa chamada "X(...)", no "Definir Funcao X"
 * ou na própria implementação. Devolve null se ali não há nome de função do fonte. */
export function find_function_definition(
    text: string,
    offset: number
): LSPFunctionDefinition | null {
    const tokens = tokenize(text);
    const i = tokens.findIndex(
        (t) => t.type == "var" && t.start <= offset && offset <= t.end
    );
    if (i < 0) return null;

    // * Variável ou campo pode ter o mesmo nome de uma função: só conta com "(" depois e sem "." antes
    const declared = is_word(tokens[i - 1], "funcao");
    const called = is_punc(tokens[i + 1], "(") && !is_punc(tokens[i - 1], ".");
    if (!declared && !called) return null;

    const name = String(tokens[i].value).toLowerCase();
    let targets = functions_of(text, tokens)
        .filter((f) => f.name.toLowerCase() == name)
        .map((f) => ({
            range: { start: f.start, end: f.end },
            name: { start: f.nameStart, end: f.nameEnd },
        }));

    if (!targets.length) {
        targets = tokens
            .filter(
                (t, j) =>
                    t.type == "var" &&
                    String(t.value).toLowerCase() == name &&
                    is_word(tokens[j - 1], "funcao") &&
                    is_word(tokens[j - 2], "definir")
            )
            .map((t) => {
                const range = { start: t.start, end: t.end };
                return { range, name: range };
            });
    }
    if (!targets.length) return null;

    return { origin: { start: tokens[i].start, end: tokens[i].end }, targets };
}
