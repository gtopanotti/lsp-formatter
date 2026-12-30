import { Expressao } from "./arvore";
import { ParteDoSql, partes_da_expressao } from "./partes_do_sql";

export interface ColunaDoSelect {
    /* O apelido ou o nome da coluna, como está no SQL. Conta, função e subselect sem apelido não têm. */
    nome?: string;
    /* O que o SELECT traz, sem o apelido: "E140NFV.CodEmp", "MAX(VlrLiq)" */
    expressao: string;
}

export interface Select {
    colunas: ColunaDoSelect[];
    /* Falso se pode haver outras: "*", pedaço que vem de variável ou SELECT ainda sem o FROM */
    completa: boolean;
}

export const E_PALAVRA = /^[\p{L}_]/u;

/* As colunas do SELECT ou, num UNION, as do primeiro, que é quem dá os nomes */
export function ler_select(texto: string, sql: Expressao): Select {
    const partes = partes_da_expressao(sql);
    const colunas: ColunaDoSelect[] = [];
    let completa = true;
    let nivel = 0;
    const contar_nivel = ({ valor }: ParteDoSql) => {
        if (valor === "(") nivel++;
        else if (valor === ")") nivel--;
    };

    // * O UNION pode começar por "(SELECT"; e o SELECT, vir depois de um "WITH x AS (SELECT ...)"
    let i = 0;
    while (partes[i]?.valor === "(") i++;
    for (; i < partes.length && (nivel || partes[i].valor !== "select"); i++) contar_nivel(partes[i]);

    let coluna: ParteDoSql[] = [];
    for (i++; i < partes.length; i++) {
        const { valor } = partes[i];
        contar_nivel(partes[i]);
        if (nivel < 0) break;
        if (nivel || (valor !== "," && valor !== "from")) {
            if (!nivel && valor === "?") completa = false;
            coluna.push(partes[i]);
            continue;
        }
        const lida = sem_quantidade(coluna);
        if (e_todas(lida)) completa = false;
        else if (lida.length) colunas.push(ler_coluna(texto, lida));
        if (valor === "from") return { colunas, completa };
        coluna = [];
    }
    // * Sem o FROM, a última coluna ainda pode estar pela metade
    return { colunas, completa: false };
}

/* Sem o "DISTINCT" e o "TOP 10" */
function sem_quantidade(coluna: ParteDoSql[]): ParteDoSql[] {
    let i = 0;
    if (coluna[i]?.valor === "distinct" || coluna[i]?.valor === "all") i++;
    if (coluna[i]?.valor === "top") for (i++; i < coluna.length && /^(?:[\d()]|percent)$/.test(coluna[i].valor); ) i++;
    return coluna.slice(i);
}

/* "*" ou "T.*" */
function e_todas(coluna: ParteDoSql[]): boolean {
    const [antes, ultima] = [undefined, ...coluna].slice(-2);
    return ultima?.valor === "*" && (!antes || antes.valor.endsWith("."));
}

function ler_coluna(texto: string, coluna: ParteDoSql[]): ColunaDoSelect {
    const apelido = achar_apelido(coluna);
    const antes = coluna[coluna.length - 2]?.valor;
    const fim_da_expressao = !apelido ? coluna.length : antes === "as" ? -2 : -1;

    let expressao = "";
    let anterior: ParteDoSql | undefined;
    for (const parte of coluna.slice(0, fim_da_expressao)) {
        if (anterior && parte.inicio > anterior.fim) expressao += " ";
        expressao += texto.slice(parte.inicio, parte.fim);
        anterior = parte;
    }

    // * Em '"SELECT " + aCol + "Emp"' não dá para saber se "Emp" é apelido ou o resto do nome
    const sozinha = coluna.length === 1 && E_PALAVRA.test(coluna[0].valor) && coluna[0].valor !== "null";
    const parte = sozinha ? coluna[0] : antes === "?" ? undefined : apelido;
    const nome = parte && texto.slice(parte.inicio, parte.fim).split(".").pop();
    return nome ? { nome, expressao } : { expressao };
}

/* Antes da última palavra de uma coluna, o que não faz dela um apelido */
const ANTES_DA_COLUNA = new Set(["distinct", "all", "and", "or", "not", "when", "then", "else", "in", "is", "like"]);

/* Em "T.CodEmp Emp" e "T.CodEmp AS Emp", o "Emp" */
export function achar_apelido(coluna: ParteDoSql[]): ParteDoSql | undefined {
    const [antes, ultima] = coluna.slice(-2);
    if (!ultima || !E_PALAVRA.test(ultima.valor) || ultima.valor === "end" || ultima.valor === "as") return undefined;
    return /^[\p{L}\p{N}_)'?]/u.test(antes.valor) && !ANTES_DA_COLUNA.has(antes.valor) ? ultima : undefined;
}
