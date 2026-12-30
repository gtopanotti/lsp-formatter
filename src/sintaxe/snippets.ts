import { alinhar_barras, colunas } from "./margem";

/* Os trechos prontos do autocomplete. Eles entram do jeito que os dois formatadores deixam o código, até na "\" do SQL,
 * para "Formatar Documento" não mudar o que acabou de ser inserido (o snippets.test.ts confere).
 *
 * Os marcadores são os do VS Code: "${1:nome}" é onde se digita, com o texto que já vem lá, e "$1" repete o que foi
 * digitado. O cursor termina no 0 ou, sem ele, depois do trecho. */
export interface Snippet {
    /* O que se digita para achar */
    nome: string;
    /* O que aparece na lista. Começa pelo nome. */
    rotulo: string;
    /* Uma variável que o trecho usa e que ele não declara, porque o "Definir" vai no começo da regra */
    falta_definir?: string;
    /* Onde cabe: "comando" até como corpo de um "Se" sem chaves, porque é um comando só; "bloco" onde cabem vários;
     * "arquivo" fora de função */
    onde: "comando" | "bloco" | "arquivo";
    /* Cada tabulação no começo da linha é um nível de indentação */
    corpo: (string | ComandoComSql)[];
}

/* Um comando com o SQL em várias linhas, que ficam alinhadas com a primeira */
interface ComandoComSql {
    antes: string;
    sql: string[];
    depois: string;
}

const EXECSQLEX: ComandoComSql = {
    antes: 'ExecSqlEx("',
    sql: ["UPDATE", "\t${1:E000TAB}", "SET", "\t${2:SitReg = :aSitReg}", "WHERE", "\t${3:CodEmp = :nCodEmp}"],
    depois: '", ${4:nRetSql}, ${5:aRetSql});',
};

/* "corpo" são as linhas depois do "AbrirCursor()", até o "FecharCursor()" */
function cursor(rotulo: string, corpo: string[]): Snippet {
    return {
        nome: "Cursor",
        rotulo,
        onde: "bloco",
        corpo: [
            "Definir Cursor Cur_${1:E000TAB};",
            {
                antes: 'Cur_$1.SQL "',
                sql: ["SELECT", "\t${3:CodEmp}", "FROM", "\t${2:$1}", "WHERE", "\t${4:CodEmp = :nCodEmp}"],
                depois: '";',
            },
            "Cur_$1.AbrirCursor();",
            ...corpo,
            "Cur_$1.FecharCursor();",
        ],
    };
}

const LER_COLUNA = "\t${5:n$3} = Cur_$1.${6:$3};$0";

export const SNIPPETS: Snippet[] = [
    cursor("Cursor com Achou", ["Se(Cur_$1.Achou)", "{", LER_COLUNA, "}"]),
    cursor("Cursor com laço", ["Enquanto(Cur_$1.Achou)", "{", LER_COLUNA, "\tCur_$1.Proximo();", "}"]),
    {
        nome: "Funcao",
        rotulo: "Funcao com Definir e contrato",
        onde: "arquivo",
        corpo: [
            "Definir Funcao ${1:NomeDaFuncao}();",
            "",
            "@ entrada: ${2:nCodEmp} @",
            "@ retorno: ${3:nVlrTot} @",
            "Funcao $1();",
            "Inicio",
            "\t${0:$3 = 0;}",
            "Fim;",
        ],
    },
    {
        nome: "ExecSqlEx",
        rotulo: "ExecSqlEx com teste do erro",
        falta_definir: "aRetSql",
        onde: "bloco",
        corpo: [EXECSQLEX, "Se($4 <> 0)", "{", "\t${0:Mensagem(Erro, $5);}", "}"],
    },
    {
        nome: "Transacao",
        rotulo: "Transacao com ExecSqlEx",
        falta_definir: "aRetSql",
        onde: "bloco",
        corpo: [
            "IniciarTransacao();",
            EXECSQLEX,
            "Se($4 <> 0)",
            "{",
            "\tDesfazerTransacao();",
            "\tMensagem(Erro, $5);",
            "}",
            "FinalizarTransacao();",
        ],
    },
    {
        nome: "Mensagem",
        rotulo: "Mensagem de erro",
        falta_definir: "aMsg",
        onde: "comando",
        corpo: ["Mensagem(Erro, ${1:aMsg});"],
    },
    {
        nome: "SQL_Criar",
        rotulo: "SQL_Criar com laço, para SQL montado na regra",
        falta_definir: "aSql",
        onde: "bloco",
        corpo: [
            "Definir Alfa CUR_${1:Consulta};",
            "SQL_Criar(CUR_$1);",
            "SQL_UsarSQLSenior2(CUR_$1, 0);",
            "SQL_UsarAbrangencia(CUR_$1, 0);",
            "SQL_DefinirComando(CUR_$1, ${2:aSql});",
            "SQL_AbrirCursor(CUR_$1);",
            "Enquanto(SQL_EOF(CUR_$1) = 0)",
            "{",
            '\tSQL_RetornarInteiro(CUR_$1, "${3:CodEmp}", ${4:n$3});$0',
            "\tSQL_Proximo(CUR_$1);",
            "}",
            "SQL_FecharCursor(CUR_$1);",
            "SQL_Destruir(CUR_$1);",
        ],
    },
];

export interface Indentacao {
    /* O espaço que já está no começo da linha em que o trecho entra */
    margem: string;
    /* Um nível a mais: tabulação ou espaços */
    nivel: string;
    tamanho_tab: number;
}

/* O trecho com os marcadores do VS Code, com "\n" entre as linhas. A margem não vai na primeira, que já está nela. */
export function montar_snippet({ corpo }: Snippet, { margem, nivel, tamanho_tab }: Indentacao): string {
    const padroes = ler_padroes(corpo.map((linha) => (typeof linha === "string" ? linha : juntar(linha))).join("\n"));
    const indentar = (linha: string) => (linha ? margem + linha.replace(/^\t+/, (tabs) => nivel.repeat(tabs.length)) : "");
    const linhas = corpo.flatMap((linha) => {
        if (typeof linha === "string") return [indentar(linha)];
        const [primeira, ...outras] = linha.sql;
        const antes = indentar(linha.antes);
        // * A tabulação só conta como tal na margem: dentro do SQL são sempre espaços, como nos formatadores
        const coluna = colunas(trocar_marcadores(antes, padroes), tamanho_tab);
        const com_marcador = [
            " ".repeat(coluna) + primeira,
            ...outras.map((sql) => " ".repeat(coluna) + sql.replace(/\t/g, " ".repeat(tamanho_tab))),
        ];
        const visiveis = com_marcador.map((sql) => trocar_marcadores(sql, padroes));
        const alinhadas = alinhar_barras(visiveis, tamanho_tab).map(
            // * No snippet, a "\" se escreve "\\"
            (sql, i) => com_marcador[i] + sql.slice(visiveis[i].length).replace("\\", "\\\\")
        );
        alinhadas[0] = antes + alinhadas[0].slice(coluna);
        alinhadas[alinhadas.length - 1] += linha.depois;
        return alinhadas;
    });
    return linhas.join("\n").slice(margem.length);
}

/* O texto que aparece no editor antes de se digitar qualquer coisa */
export function expandir_snippet(montado: string): string {
    return trocar_marcadores(montado, ler_padroes(montado)).replace(/\\\\/g, "\\");
}

const MARCADOR = /\$\{(\d+):([^{}]*)\}|\$(\d+)/g;

/* O texto que já vem em cada marcador */
function ler_padroes(texto: string): Map<string, string> {
    return new Map([...texto.matchAll(MARCADOR)].flatMap(([, numero, padrao]) => (numero ? [[numero, padrao]] : [])));
}

function trocar_marcadores(texto: string, padroes: Map<string, string>): string {
    return texto.replace(MARCADOR, (_, numero?: string, padrao?: string, repete?: string) =>
        trocar_marcadores(padrao ?? padroes.get(numero ?? repete!) ?? "", padroes)
    );
}

function juntar({ antes, sql, depois }: ComandoComSql): string {
    return antes + sql.join("\n") + depois;
}
