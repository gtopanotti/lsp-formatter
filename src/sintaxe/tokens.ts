/* Tokens da LSP com posição. O espaço e os comentários antes de cada token ficam presos a ele, e
 * o último token ("fim_texto") leva o que sobra no fim do arquivo: juntando tudo na ordem, sai o
 * texto original, caractere por caractere. */

export interface Espaco {
    tipo: "espaco" | "comentario_arroba" | "comentario_bloco";
    texto: string;
    inicio: number;
    fim: number;
    /* Comentário sem o fechamento */
    aberto?: true;
}

export function e_comentario(espaco: Espaco): boolean {
    return espaco.tipo !== "espaco";
}

export type TipoToken =
    | "nome"
    | "reservada"
    | "numero"
    | "texto"
    | "operador"
    | "pontuacao"
    | "desconhecido"
    | "fim_texto";

export interface Token {
    tipo: TipoToken;
    /* Como está no fonte */
    texto: string;
    /* Para comparar: em minúsculas, porque a LSP não diferencia */
    valor: string;
    inicio: number;
    fim: number;
    antes: Espaco[];
    /* Texto entre aspas sem a aspa de fechamento */
    aberto?: true;
    /* Onde falta a "\" que faz o texto continuar na linha seguinte */
    sem_barra?: number[];
}

export const TIPOS_DE_VARIAVEL = new Set([
    "alfa",
    "numero",
    "data",
    "cursor",
    "lista",
    "tabela",
    "grid",
]);

export const RESERVADAS = new Set([
    ...TIPOS_DE_VARIAVEL,
    "funcao",
    "se",
    "senao",
    "enquanto",
    "para",
    "e",
    "ou",
    "definir",
    "inicio",
    "fim",
    "execsql",
    "continue",
    "pare",
    "regra",
    "vapara",
]);

const RESERVADAS_COMPOSTAS: { [valor: string]: string } = { execsql: "ExecSql", vapara: "VaPara" };

/* A palavra reservada com as maiúsculas que o formatador usa: "Definir", "ExecSql" */
export function reservada_legivel(valor: string): string {
    return RESERVADAS_COMPOSTAS[valor] ?? valor[0].toUpperCase() + valor.slice(1);
}

/* Do mais longo para o mais curto. Ler pela lista, e não juntar todo sinal seguido, é o que
 * separa o "-" de "nX=-1" e "nX>-1". */
const OPERADORES = ["++", "--", "<>", "<=", ">=", "!=", "+", "-", "*", "/", "%", "=", "<", ">"];

const ESPACOS = /\s+/y;
const NOME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMERO = /\d+(?:\.\d+)?/y;
const ARROBA = /@[^@\r\n]*@?/y;

function casar(padrao: RegExp, texto: string, pos: number): number {
    padrao.lastIndex = pos;
    return padrao.test(texto) ? padrao.lastIndex : pos;
}

/* "\" no fim da linha. Depois dela pode haver espaço e até comentário. */
const CONTINUA = /\\\s*(?:@[^@]*@?\s*)?$/;
const COMENTARIO_OU_TEXTO = /@[^@]*@?|\/\*.*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g;

/* A linha, lida como código, faz sentido: só tem "\" no fim se deixa um texto aberto */
function e_codigo(linha: string): boolean {
    return /["']/.test(linha.replace(COMENTARIO_OU_TEXTO, "")) === CONTINUA.test(linha);
}

/* Numa linha de texto sem a "\", até onde o texto segue da linha seguinte (que começa em "pos") em
 * diante, ou 0 se o que falta é a aspa. Decide pela primeira linha que tenha aspa ou "\": o texto só
 * chega nela se ela não fizer sentido como código e fizer como o resto dele. */
function texto_segue_ate(texto: string, pos: number, aspa: string): number {
    while (pos < texto.length) {
        const quebra = texto.indexOf("\n", pos);
        const linha = texto.slice(pos, quebra < 0 ? texto.length : quebra).trimEnd();
        if (linha.includes(aspa) || CONTINUA.test(linha)) {
            const fecha = linha.replace(/\\./g, "  ").indexOf(aspa);
            const e_texto = !e_codigo(linha) && (fecha < 0 || e_codigo(linha.slice(fecha + 1)));
            return e_texto ? pos : 0;
        }
        if (quebra < 0 || /[;{}]$/.test(linha)) return 0;
        pos = quebra + 1;
    }
    return 0;
}

/* Fim do texto entre aspas que começa em "pos". Só passa para a linha seguinte se a linha tiver
 * a "\" de continuação; sem ela, o texto acaba ali, para uma aspa que ainda não foi fechada não
 * engolir o resto do arquivo. A exceção é a linha que está sendo digitada no meio de um SQL, ainda
 * sem a "\": parar nela faria todo o resto do SQL ser lido como código. */
function fim_do_texto(texto: string, pos: number): { fim: number; aberto: boolean; sem_barra: number[] } {
    const aspa = texto[pos];
    const sem_barra: number[] = [];
    let continua = false;
    let segue_ate = 0;
    let i = pos + 1;
    while (i < texto.length) {
        const ch = texto[i];
        if (ch === aspa) return { fim: i + 1, aberto: false, sem_barra };
        if (ch === "\\") {
            const seguinte = texto[i + 1];
            if (seguinte === undefined || /\s/.test(seguinte)) {
                continua = true;
                i++;
            } else i += 2;
            continue;
        }
        if (ch === "\n") {
            if (!continua) {
                const fim = texto[i - 1] === "\r" ? i - 1 : i;
                if (i >= segue_ate) segue_ate = texto_segue_ate(texto, i + 1, aspa);
                if (!segue_ate) return { fim, aberto: true, sem_barra };
                sem_barra.push(fim);
            }
            continua = false;
        }
        i++;
    }
    return { fim: texto.length, aberto: true, sem_barra };
}

function ler_espaco(texto: string, pos: number): Espaco | null {
    let fim = casar(ESPACOS, texto, pos);
    if (fim > pos) return { tipo: "espaco", texto: texto.slice(pos, fim), inicio: pos, fim };

    if (texto[pos] === "@") {
        fim = casar(ARROBA, texto, pos);
        const espaco: Espaco = {
            tipo: "comentario_arroba",
            texto: texto.slice(pos, fim),
            inicio: pos,
            fim,
        };
        if (fim === pos + 1 || texto[fim - 1] !== "@") espaco.aberto = true;
        return espaco;
    }

    if (texto.startsWith("/*", pos)) {
        const fecha = texto.indexOf("*/", pos + 2);
        fim = fecha < 0 ? texto.length : fecha + 2;
        const espaco: Espaco = {
            tipo: "comentario_bloco",
            texto: texto.slice(pos, fim),
            inicio: pos,
            fim,
        };
        if (fecha < 0) espaco.aberto = true;
        return espaco;
    }
    return null;
}

function ler_token(texto: string, pos: number, antes: Espaco[]): Token {
    const token = (tipo: TipoToken, fim: number): Token => {
        const trecho = texto.slice(pos, fim);
        return { tipo, texto: trecho, valor: trecho, inicio: pos, fim, antes };
    };

    if (pos >= texto.length) return token("fim_texto", pos);

    let fim = casar(NOME, texto, pos);
    if (fim > pos) {
        const tok = token("nome", fim);
        tok.valor = tok.texto.toLowerCase();
        if (RESERVADAS.has(tok.valor)) tok.tipo = "reservada";
        return tok;
    }

    fim = casar(NUMERO, texto, pos);
    if (fim > pos) return token("numero", fim);

    const ch = texto[pos];
    if (ch === '"' || ch === "'") {
        const lido = fim_do_texto(texto, pos);
        const tok = token("texto", lido.fim);
        if (lido.aberto) tok.aberto = true;
        if (lido.sem_barra.length) tok.sem_barra = lido.sem_barra;
        return tok;
    }

    if (",;:(){}.[]".includes(ch)) return token("pontuacao", pos + 1);

    const operador = OPERADORES.find((op) => texto.startsWith(op, pos));
    if (operador) return token("operador", pos + operador.length);

    // * Um emoji ocupa duas posições
    return token("desconhecido", pos + (texto.codePointAt(pos)! > 0xffff ? 2 : 1));
}

/* Todos os tokens do fonte, terminando sempre com um "fim_texto" */
export function ler_tokens(texto: string): Token[] {
    const tokens: Token[] = [];
    let pos = 0;
    for (;;) {
        const antes: Espaco[] = [];
        for (let e = ler_espaco(texto, pos); e; e = ler_espaco(texto, pos)) {
            antes.push(e);
            pos = e.fim;
        }
        const tok = ler_token(texto, pos, antes);
        tokens.push(tok);
        if (tok.tipo === "fim_texto") return tokens;
        pos = tok.fim;
    }
}

/* Conteúdo de um token de texto: sem as aspas, sem a "\" (e o que vier depois dela) no fim de
 * cada linha continuada e com os escapes resolvidos. */
export function conteudo_do_texto(tok: Token): string {
    return tok.texto
        .slice(1, tok.aberto ? undefined : -1)
        .replace(/\\[^\S\r\n]*(?:@[^@\r\n]*@?[^\S\r\n]*)?(?=\r?\n)/g, "")
        .replace(/\\(\S)/g, "$1");
}
