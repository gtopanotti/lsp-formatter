import { Token, ler_tokens } from "./tokens";

/* Trava de segurança do formatador: confere, token a token, que o texto formatado é o mesmo código.
 * Lê os dois textos do zero, sem saber como o formatado foi feito, e lança um erro na primeira
 * diferença que não seja uma destas:
 * - espaço e quebra de linha entre os tokens;
 * - maiúsculas de palavra reservada;
 * - ";" acrescentado depois de "Fim" e de "AbrirCursor()";
 * - no texto em várias linhas, o espaço em volta da "\" e a tabulação que indenta a linha;
 * - no SQL de cursor, ExecSql e ExecSqlEx, o espaço fora dos literais, as maiúsculas e os parênteses
 *   que só repetem os de fora.
 * Comentário é conferido como token: não some, não muda e não troca de lugar com o código. */

/* Offsets de um mesmo caractere não branco: [no original, no formatado] */
export type Casado = [number, number];

/* Token, comentário ou pedaço de SQL */
interface Peca {
    tipo: string;
    texto: string;
    valor: string;
    inicio: number;
    token?: Token;
}

/* Devolve os caracteres casados entre os dois textos, em ordem. Ficam de fora os que só existem em
 * um deles: ";", "\" de texto e parênteses dobrados do SQL. */
export function conferir_tokens(original: string, formatado: string): Casado[] {
    const ori = separar_pecas(original);
    const fmt = separar_pecas(formatado);
    const casados: Casado[] = [];
    let j = 0;
    for (let i = 0; i < ori.length; i++, j++) {
        if (fmt[j]?.valor === ";" && ori[i].valor !== ";" && aceita_ponto_e_virgula(ori, i)) j++;
        if (!fmt[j] || !combinam(ori, i, fmt[j], casados)) divergencia(original, ori[i]);
    }
    if (j < fmt.length) divergencia(original, ori[ori.length - 1]);
    return casados;
}

function divergencia(original: string, { texto, inicio }: Peca): never {
    const linhas = original.slice(0, inicio).split("\n");
    const onde = texto ? `"${texto.split(/\r?\n/)[0].slice(0, 40)}"` : "o fim do arquivo";
    throw new Error(
        `O texto formatado não bate com o original: ${onde} ` +
            `(${linhas.length}:${linhas[linhas.length - 1].length + 1})`
    );
}

function separar_pecas(texto: string): Peca[] {
    const pecas: Peca[] = [];
    for (const token of ler_tokens(texto)) {
        for (const e of token.antes) if (e.tipo !== "espaco") pecas.push({ ...e, valor: e.texto });
        pecas.push({ tipo: token.tipo, texto: token.texto, valor: token.valor, inicio: token.inicio, token });
    }
    return pecas;
}

function combinam(ori: Peca[], i: number, b: Peca, casados: Casado[]): boolean {
    const a = ori[i];
    if (a.tipo !== b.tipo) return false;
    if (a.texto === b.texto || (a.tipo === "reservada" && a.valor === b.valor)) {
        casar(a, b, casados);
        return true;
    }
    if (!a.token || !b.token || a.tipo !== "texto") return false;
    const achados = conferir_texto(a.token, b.token, e_sql(ori, i));
    if (!achados) return false;
    for (const c of achados) casados.push(c);
    return true;
}

function casar(a: Peca, b: Peca, casados: Casado[]) {
    for (let k = 0; k < a.texto.length; k++)
        if (!/\s/.test(a.texto[k])) casados.push([a.inicio + k, b.inicio + k]);
}

/* A peça "i" é a primeira depois de um "Fim" ou de um "Cur_X.AbrirCursor()", e o que vem não continua
 * a expressão. O nome depois do ponto ("Cur_X.Fim") não fecha bloco. */
function aceita_ponto_e_virgula(ori: Peca[], i: number): boolean {
    const { tipo, valor } = ori[i];
    if (tipo === "operador" || (tipo === "pontuacao" && valor !== "}" && valor !== "{")) return false;
    if (tipo === "reservada" && (valor === "e" || valor === "ou")) return false;
    if (!ori[i - 1]?.token) return false;
    const [um, dois, tres, quatro] = tokens_antes(ori, i, 4);
    if (um?.tipo === "reservada" && um.valor === "fim") return dois?.valor !== ".";
    return um?.valor === ")" && dois?.valor === "(" && tres?.valor === "abrircursor" && quatro?.valor === ".";
}

/* O texto é o SQL de um cursor, de um ExecSql ou de um ExecSqlEx */
function e_sql(pecas: Peca[], i: number): boolean {
    const [um, dois] = tokens_antes(pecas, i, 2).map((p) => p.valor);
    return um === "execsql" || (um === "sql" && dois === ".") || (um === "(" && dois === "execsqlex");
}

/* Do mais próximo para o mais distante, sem contar os comentários */
function tokens_antes(pecas: Peca[], i: number, quantos: number): Peca[] {
    const tokens: Peca[] = [];
    for (let k = i - 1; k >= 0 && tokens.length < quantos; k--) if (pecas[k].token) tokens.push(pecas[k]);
    return tokens;
}

// * Texto entre aspas

/* Compara o conteúdo de dois tokens de texto. Devolve os caracteres casados, ou undefined se o
 * conteúdo mudou. Usado também pelo impressor, para não aproveitar um SQL que saiu diferente. */
export function conferir_texto(a: Token, b: Token, sql: boolean): Casado[] | undefined {
    if (a.aberto || b.aberto || a.texto[0] !== b.texto[0]) return undefined;
    return conferir_linhas(a, b) ?? (sql ? conferir_sql(a, b) : undefined);
}

/* Linha de um texto, sem a "\" do fim e o espaço em volta dela */
const LINHA_CONTINUADA = /^([^\S\n]*)(.*?)\s*\\[^\S\n]*$/;
const ULTIMA_LINHA = /^([^\S\n]*)(.*)$/s;

function conferir_linhas(a: Token, b: Token): Casado[] | undefined {
    const linhas_a = a.texto.split("\n");
    const linhas_b = b.texto.split("\n");
    if (linhas_a.length !== linhas_b.length) return undefined;

    const casados: Casado[] = [];
    let ini_a = a.inicio;
    let ini_b = b.inicio;
    for (let k = 0; k < linhas_a.length; k++) {
        const padrao = k < linhas_a.length - 1 ? LINHA_CONTINUADA : ULTIMA_LINHA;
        const lida_a = padrao.exec(linhas_a[k]);
        const lida_b = padrao.exec(linhas_b[k]);
        if (!lida_a || !lida_b || lida_a[2] !== lida_b[2]) return undefined;
        // * A indentação só pode mudar para trocar a tabulação por espaços. Numa linha em branco ela é o
        // * espaço antes da "\"
        const em_espacos = k > 0 && lida_a[1].includes("\t") && /^ *$/.test(lida_b[1]);
        if (lida_a[2] && lida_a[1] !== lida_b[1] && !em_espacos) return undefined;
        for (let c = 0; c < lida_a[2].length; c++)
            if (!/\s/.test(lida_a[2][c]))
                casados.push([ini_a + lida_a[1].length + c, ini_b + lida_b[1].length + c]);
        ini_a += linhas_a[k].length + 1;
        ini_b += linhas_b[k].length + 1;
    }
    return casados;
}

// * SQL

/* Os pedaços do SQL. O ":" faz parte do nome da variável, e letra colada em número, do número: separar
 * ou juntar qualquer um deles muda o SQL. Literal com '' é um só, e sem fechar vai até o fim. */
const PEDACO_DE_SQL =
    /(?<espaco>(?:\s|\\[^\S\n]*\n)+)|(?<comentario>--[^\n]*|\/\*.*?(?:\*\/|$))|(?<literal>'(?:[^']|'')*(?:'|$))|(?<nome>:?[\p{L}_][\p{L}\p{N}_$#]*)|(?<numero>\d[\p{L}\p{N}_.]*)|<>|<=|>=|!=|\|\||./gsu;

function separar_sql(token: Token): Peca[] {
    const pecas: Peca[] = [];
    // * Sem as aspas
    for (const achado of token.texto.slice(1, -1).matchAll(PEDACO_DE_SQL)) {
        const grupos = achado.groups!;
        if (grupos.espaco) continue;
        const tipo = grupos.nome ? "nome" : "outro";
        const inicio = token.inicio + 1 + achado.index!;
        pecas.push({ tipo, texto: achado[0], valor: achado[0], inicio });
    }
    return pecas;
}

/* Os dois SQL têm os mesmos pedaços, a menos do espaço entre eles, da troca de um nome por ele todo
 * em maiúsculas e do par de parênteses que só repete o de fora: "((a = b))". */
function conferir_sql(a: Token, b: Token): Casado[] | undefined {
    const ori = separar_sql(a);
    const fmt = separar_sql(b);
    const dobrados = parenteses_dobrados(ori);
    const pulados = new Set<number>();
    const casados: Casado[] = [[a.inicio, b.inicio]];
    let j = 0;
    for (let i = 0; i < ori.length; i++) {
        if (pulados.has(i)) continue;
        const par = dobrados.get(i);
        if (j < fmt.length && mesmo_pedaco(ori[i], fmt[j])) casar(ori[i], fmt[j++], casados);
        else if (par !== undefined) pulados.add(par);
        else return undefined;
    }
    casados.push([a.fim - 1, b.fim - 1]);
    return j === fmt.length ? casados : undefined;
}

function mesmo_pedaco(a: Peca, b: Peca): boolean {
    return a.texto === b.texto || (a.tipo === "nome" && a.texto.toUpperCase() === b.texto);
}

/* Os pares de parênteses que estão logo dentro de outro par, sem nada entre os dois: posição do "("
 * e do ")" do par de dentro. Com vírgula dentro é uma lista: "((1, 2))" não é "(1, 2)". */
function parenteses_dobrados(pecas: Peca[]): Map<number, number> {
    const pares = new Map<number, number>();
    const abertos: { inicio: number; virgula: boolean }[] = [];
    const listas = new Set<number>();
    pecas.forEach(({ texto }, i) => {
        if (texto === "(") abertos.push({ inicio: i, virgula: false });
        else if (texto === "," && abertos.length) abertos[abertos.length - 1].virgula = true;
        else if (texto === ")" && abertos.length) {
            const { inicio, virgula } = abertos.pop()!;
            pares.set(inicio, i);
            if (virgula) listas.add(inicio);
        }
    });
    const dobrados = new Map<number, number>();
    for (const [abre, fecha] of pares)
        if (pares.get(abre - 1) === fecha + 1 && !listas.has(abre)) dobrados.set(abre, fecha);
    return dobrados;
}
