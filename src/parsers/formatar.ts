import { analisar } from "../sintaxe/analisar";
import { conferir_tokens } from "../sintaxe/conferir";
import { imprimir } from "../sintaxe/imprimir";
import { CaracterCasado, conferir_divergencias } from "./Validador";
import { LSPParser } from "./lsp/LSPParser";
import { unparse_global } from "./lsp/UnParser";
import { PSQLParser } from "./plsql/PSQLParser";

/* Os dois formatadores, com a mesma entrada e a mesma saída: o "novo" (árvore de src/sintaxe), que é o padrão, e o
 * "atual" (LSPParser, UnParser e Validador), que é o antigo, escolhidos na configuração "lsp.formatador". Lançam um erro
 * com "(linha:coluna)" no fim quando não dá para formatar, e aí nada pode ser aplicado. */
export type Formatador = "atual" | "novo";

export interface Formatado {
    texto: string;
    /* Para o gerar_edicoes: os caracteres que são os mesmos no original e no formatado */
    casados: CaracterCasado[];
}

export interface OpcoesDeFormatacao {
    /* O espaço antes de todas as linhas, quando o original é um trecho do documento */
    margem?: string;
    /* A configuração "lsp.formatarSql". Desligada, nenhum texto entre aspas muda, nem no alinhamento da "\": o SQL
     * também é montado em variável, e ali não dá para ter certeza de que é SQL. */
    formatar_sql?: boolean;
}

export function formatar(
    formatador: Formatador,
    original: string,
    eol: "\n" | "\r\n",
    tamanho_tab: number,
    { margem = "", formatar_sql = true }: OpcoesDeFormatacao = {}
): Formatado {
    return formatador === "novo"
        ? formatar_novo(original, eol, tamanho_tab, margem, formatar_sql)
        : formatar_atual(original, eol, tamanho_tab, margem, formatar_sql);
}

function formatar_atual(
    original: string,
    eol: "\n" | "\r\n",
    tamanho_tab: number,
    margem: string,
    com_sql: boolean
): Formatado {
    const texto = unparse_global(new LSPParser(original, com_sql).parse_toplevel(), eol, tamanho_tab, margem);
    return { texto, casados: conferir_divergencias(original, texto) };
}

function formatar_novo(
    original: string,
    eol: "\n" | "\r\n",
    tamanho_tab: number,
    margem: string,
    com_sql: boolean
): Formatado {
    const { programa, erros } = analisar(original);
    if (erros.length) {
        const linhas = original.slice(0, erros[0].inicio).split("\n");
        const local = `(${linhas.length}:${linhas[linhas.length - 1].length + 1})`;
        throw new Error(`${erros[0].mensagem} ${local}`);
    }
    const texto = imprimir(programa, { eol, tamanho_tab, formatar_sql: com_sql ? formatar_sql : undefined, margem });
    return { texto, casados: conferir_tokens(original, texto) };
}

/* SQL que o PSQLParser não lê fica como está */
function formatar_sql(sql: string): string | undefined {
    try {
        return PSQLParser.unparse(new PSQLParser(sql).parse());
    } catch {
        return undefined;
    }
}
