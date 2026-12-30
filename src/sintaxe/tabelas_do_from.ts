/* Tabelas do FROM de um SELECT, como escritas e na ordem. Não usa o PSQLParser: ele não aceita todo
 * SQL que o banco aceita, e aqui basta o nome das tabelas. */
export function tabelas_do_from(sql: string): string[] {
    const partes = sql.match(PARTES_DO_SQL) ?? [];
    // * As tabelas de subconsulta só interessam quando a consulta de fora não tem nenhuma
    const de_fora = procurar(partes, true);
    return de_fora.length ? de_fora : procurar(partes, false);
}

/* Texto entre aspas, comentário, palavra (com ":" na frente se for variável da regra) ou sinal */
const PARTES_DO_SQL =
    /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|:?[\p{L}_][\p{L}\p{N}_$#.]*|[^\s\p{L}_]/gu;

const FIM_DO_FROM = new Set([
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

/* Fora do FROM, esperando uma tabela ou depois de uma */
type Ponto = "fora" | "tabela" | "depois";

function procurar(partes: string[], so_de_fora: boolean): string[] {
    const tabelas: string[] = [];
    let nivel = 0;
    let ponto: Ponto = "fora";
    /* Em que ponto cada parêntese aberto deixou a consulta de fora */
    const pendentes: Ponto[] = [];

    for (let i = 0; i < partes.length; i++) {
        const parte = partes[i];
        if (parte === "(") {
            nivel++;
            pendentes.push(ponto === "tabela" ? "depois" : ponto);
            ponto = "fora";
            continue;
        }
        if (parte === ")") {
            nivel--;
            ponto = pendentes.pop() ?? "fora";
            continue;
        }
        if (so_de_fora && nivel > 0) continue;

        const palavra = parte.toLowerCase();
        if (palavra === "from") ponto = "tabela";
        else if (ponto === "fora") continue;
        else if (parte === "," || palavra === "join") ponto = "tabela";
        else if (FIM_DO_FROM.has(palavra)) ponto = "fora";
        else if (ponto === "tabela" && /^[\p{L}_]/u.test(parte)) {
            // * "TABLE(...)" ou "__Inserir(...)" não é nome de tabela
            if (partes[i + 1] !== "(" && !tabelas.some((t) => t.toLowerCase() === palavra))
                tabelas.push(parte);
            ponto = "depois";
        }
    }
    return tabelas;
}
