import * as assert from "assert";
import { Formatador, formatar } from "../../parsers/formatar";
import { gerar_edicoes } from "../../parsers/gerar_edicoes";
import { analisar } from "../../sintaxe/analisar";
import { ler_tokens } from "../../sintaxe/tokens";

const com = (formatador: Formatador) => (texto: string, tamanho_tab = 4) =>
    formatar(formatador, texto, texto.includes("\r\n") ? "\r\n" : "\n", tamanho_tab).texto;
const novo = com("novo");
const atual = com("atual");
const junta = (...linhas: string[]) => linhas.join("\n");

/* Preenchimento até a "\", com a largura mínima de 100 */
const barra = (linha: string) => linha.padEnd(100) + "\\";

/* Um pouco de tudo o que o atual aceita: aqui os dois têm de dar a mesma saída */
const FONTE = junta(
    "",
    "/* cabeçalho",
    "     da regra */",
    "DEFINIR alfa aNome[10];   @ nome @",
    "definir Numero nX; nX=0;",
    "definir Tabela tPos[4] = { numero nPos; @ campo @",
    "alfa aPos[2]; };",
    "Definir interno.com.empresa.Gravar wsCli;",
    "Definir Funcao Calcular(numero pVal, alfa pNom);",
    "",
    "",
    "",
    'Cur_Cli.SQL "select CLIENTE.NOME, NOTA.* \\',
    "   from CLIENTE, NOTA where CLIENTE.COD = :nX and (CLIENTE.TIPO = 'a  b' or CLIENTE.TIPO is null) \\ ",
    ' order by CLIENTE.NOME desc"; ',
    "Cur_Cli.AbrirCursor()",
    "se ((nX>1)E(Cur_Cli.Achou)) inicio @ achou @",
    '  aNome="a \\"b\\"   c"+Cur_Cli.Nome; nX++;',
    "",
    "FIM senao SE (nX<>2) nX = tPos[nX+1].nPos;",
    "@ antes do senao @",
    "",
    "",
    "senao { vapara FimRegra; }",
    "@ depois @ nX = -1;",
    "Se (nX = 1)",
    "",
    "   Se (nX = 2) nX = 3;",
    "   @ no nível do Se de dentro @",
    "",
    "nX = 4;",
    "Enquanto (nX<3) { pare; }",
    'Para (nX=0;nX<3;nX++) ListaX.AdicionarCampo("Cod",NUMERO);',
    'aSql = "where A = 1 \\',
    '\tand B = 2";',
    'execsql "update CLIENTE set NOME = \'x\' where COD = 1";',
    'nX = ExecSqlEx("delete from CLIENTE where COD = 1", nX, aNome);',
    "@ aberto",
    "regra 10;",
    "FimRegra:",
    "",
    "funcao Calcular(numero pVal, alfa pNom);",
    "",
    "{ @ corpo @ }",
    ""
);

suite("Formatador novo", () => {
    test("a mesma saída do atual, com LF, CRLF e outra tabulação", () => {
        assert.ok(novo(FONTE).includes("Se((nX > 1) E (Cur_Cli.Achou))\nInicio\n\t@ achou @\n"));
        assert.strictEqual(novo(FONTE), atual(FONTE));
        assert.strictEqual(novo(FONTE, 2), atual(FONTE, 2));
        const crlf = FONTE.replace(/\n/g, "\r\n");
        assert.strictEqual(novo(crlf), atual(crlf));
    });

    test("formatar de novo não muda nada", () => {
        const saida = novo(FONTE);
        assert.strictEqual(novo(saida), saida);
        assert.deepStrictEqual(analisar(saida).erros, []);
    });

    test("as edições levam do original à saída", () => {
        const { texto, casados } = formatar("novo", FONTE, "\n", 4);
        let resultado = "";
        let pos = 0;
        for (const e of gerar_edicoes(FONTE, texto, casados)) {
            resultado += FONTE.slice(pos, e.inicio) + e.texto;
            pos = e.fim;
        }
        assert.strictEqual(resultado + FONTE.slice(pos), texto);
    });

    test("com erro de sintaxe, recusa e diz onde", () => {
        assert.throws(() => novo("nX = 1;\nSe (nX = 1 nY = 2;"), /\(2:\d+\)$/);
        // * Cortado em qualquer ponto: ou formata ou recusa com o lugar
        for (let i = 0; i < FONTE.length; i++)
            try {
                novo(FONTE.slice(0, i));
            } catch (e) {
                assert.match(e.message, /\(\d+:\d+\)$/);
            }
    });
});

suite("Formatador novo: o que o atual recusa ou erra", () => {
    const recusa = (texto: string) => assert.throws(() => atual(texto));

    test("sinal negativo colado no operador", () => {
        const texto = "Se (nX>-1) nY=-1;";
        recusa(texto);
        assert.strictEqual(novo(texto), "Se(nX > -1)\n\tnY = -1;");
        assert.strictEqual(novo("nX = nY - (-(-1));nX=- -1;nX=-(nY);"), "nX = nY - (-(-1));\nnX = - -1;\nnX = -(nY);");
    });

    test("comentário no meio do comando: fica na linha dele, e as quebras de linha também", () => {
        const texto = junta(
            "{",
            'aSql="A, " +   @ um @',
            '           "B, "+',
            '      /* "C, " + */ "D"  @ fim @ ;',
            "Calcular(nX, @ dois",
            "nY);",
            "}"
        );
        recusa(texto);
        const saida = junta(
            "{",
            '\taSql = "A, " + @ um @',
            '\t\t"B, " +',
            '\t\t/* "C, " + */ "D" @ fim @ ;',
            "\tCalcular(nX, @ dois",
            "\t\tnY);",
            "}"
        );
        assert.strictEqual(novo(texto), saida);
        assert.strictEqual(novo(saida), saida);
        assert.strictEqual(
            novo("Definir Tabela tX[2] = { Numero nA @ três\n; };"),
            junta("Definir Tabela tX[2] =", "{", "\tNumero nA @ três", "\t\t;", "};")
        );
        // * Sem comentário, o comando vai para uma linha só, como no atual
        assert.strictEqual(novo('aSql = "A" +\n"B";'), 'aSql = "A" + "B";');
    });

    test('";" só é acrescentado depois de "Fim" e de "AbrirCursor()"; no resto fica como estava', () => {
        const texto = junta(
            'Cur_X.SQL aSql',
            "Cur_X.AbrirCursor()",
            "Se (nX = 1) { Cur_X.FecharCursor() };",
            "Se (nX = 2) Inicio Pare; Fim",
            "ExecSql aSql;;"
        );
        recusa(texto);
        assert.strictEqual(
            novo(texto),
            junta(
                "Cur_X.SQL aSql",
                "Cur_X.AbrirCursor();",
                "Se(nX = 1)",
                "{",
                "\tCur_X.FecharCursor()",
                "};",
                "Se(nX = 2)",
                "Inicio",
                "\tPare;",
                "Fim;",
                "ExecSql aSql;;"
            )
        );
    });

    test("parênteses dobrados ficam", () => {
        assert.strictEqual(atual("Se ((nX = 1)) nY = 2;"), "Se(nX = 1)\n\tnY = 2;");
        assert.strictEqual(novo("Se ((nX = 1)) nY = 2;"), "Se((nX = 1))\n\tnY = 2;");
    });

    test("laço que é o comando único de um Se leva o corpo junto", () => {
        const texto = "Se (nX = 1) Enquanto (nY < 3) { nY++; } Senao nY = 0;";
        assert.strictEqual(
            novo(texto),
            junta("Se(nX = 1)", "\tEnquanto(nY < 3)", "\t{", "\t\tnY++;", "\t}", "Senao ", "\tnY = 0;")
        );
    });

    test("a última linha de um texto não some, nem o comentário depois da barra ganha outra", () => {
        const espaco = 'aSql = "A = B\\\n   " + aFiltro;';
        assert.strictEqual(atual(espaco), 'aSql = "A = B" + aFiltro;');
        assert.strictEqual(novo(espaco), junta(barra('aSql = "A = B').replace("\\", " ".repeat(8)) + "\\", '   " + aFiltro;'));
        const comentado = 'aSql = "A, \\ @ ok @\n   B";';
        assert.strictEqual(novo(comentado), comentado);
    });

    test("tabulação no meio de um texto fica; na indentação das linhas dele, vira espaços", () => {
        assert.strictEqual(novo('aSep = "a\tb";'), 'aSep = "a\tb";');
        assert.ok(novo('aSql = "a \\\n\t\tb\tc";').endsWith('\\\n        b\tc";'));
    });

    test("condição sem parênteses não cola no Se", () => {
        assert.strictEqual(novo("Se nX = 1 nY = 2;"), "Se nX = 1\n\tnY = 2;");
    });
});

suite("Formatador novo: SQL", () => {
    const sql = (texto: string) => `Cur_X.SQL "${texto}";`;

    test("FOR UPDATE continua sendo lido depois de formatado", () => {
        for (const formatar_com of [novo, atual]) {
            const saida = formatar_com(sql("select A from T where B = 1 for update"));
            assert.ok(saida.endsWith('FOR UPDATE";'), saida);
            assert.strictEqual(formatar_com(saida), saida);
        }
    });

    test("parênteses dobrados no SQL: o atual recusa o arquivo, o novo formata", () => {
        const texto = sql("select A from T where ((B = 1))");
        assert.throws(() => atual(texto));
        assert.match(novo(texto), /\n +\(B = 1\)";$/);
    });

    test("SQL que sairia diferente fica como está", () => {
        // * O PSQLParser lê '' como dois literais e "1E5" como "1 E5"
        for (const texto of ["select 'a''b' from T", "select 1E5 from T", "select A from T where"])
            assert.strictEqual(novo(sql(texto)), sql(texto));
        const literal_em_duas_linhas = "Cur_X.SQL \"select A from T where B = 'x \\\ny'\";";
        assert.ok(novo(literal_em_duas_linhas).endsWith("\\\ny'\";"));
    });
});

suite("Sem mexer no SQL (F4)", () => {
    const sem_sql = (formatador: Formatador, texto: string) =>
        formatar(formatador, texto, texto.includes("\r\n") ? "\r\n" : "\n", 4, { formatar_sql: false });
    const entre_aspas = (texto: string) =>
        ler_tokens(texto).filter((t) => t.tipo === "texto").map((t) => t.texto);

    const SQL = junta('"select A,b  from T \\  ', "\t  where A = :nX   \\ @ ok @", "   \\", "and ((B = 'x  y'))\"");
    const CARTA = junta('"Prezado   cliente,\\', '\t  obrigado.  "');

    for (const formatador of ["atual", "novo"] as const) {
        test(`${formatador}: todo texto entre aspas fica igual e o código em volta é formatado`, () => {
            const texto = junta(
                `cur_x.sql   ${SQL};cur_x.abrircursor()`,
                `se (nX=1){execsql ${SQL};`,
                `nX=execsqlex(${SQL},nRet,aRet);`,
                `aSql=${SQL}+aFiltro ;`,
                `Mensagem(Erro,${CARTA}); aSep="a\tb"; }`
            );
            const saida = junta(
                `cur_x.sql ${SQL};`,
                "cur_x.abrircursor();",
                "Se(nX = 1)",
                "{",
                `\tExecSql ${SQL};`,
                `\tnX = execsqlex(${SQL}, nRet, aRet);`,
                `\taSql = ${SQL} + aFiltro;`,
                `\tMensagem(Erro, ${CARTA});`,
                '\taSep = "a\tb";',
                "}"
            );
            assert.strictEqual(sem_sql(formatador, texto).texto, saida);
            assert.strictEqual(sem_sql(formatador, saida).texto, saida);
            const crlf = (t: string) => t.replace(/\n/g, "\r\n");
            assert.strictEqual(sem_sql(formatador, crlf(texto)).texto, crlf(saida));
        });

        test(`${formatador}: o resto sai como com a opção ligada, e as edições não entram nos textos`, () => {
            const { texto, casados } = sem_sql(formatador, FONTE);
            assert.deepStrictEqual(entre_aspas(texto), entre_aspas(FONTE));
            const sem_textos = (t: string) =>
                ler_tokens(t).reduceRight((r, { tipo, inicio, fim }) => (tipo === "texto" ? r.slice(0, inicio) + r.slice(fim) : r), t);
            assert.strictEqual(sem_textos(texto), sem_textos(com(formatador)(FONTE)));
            assert.notStrictEqual(texto, com(formatador)(FONTE));

            const textos = ler_tokens(FONTE).filter((t) => t.tipo === "texto");
            for (const e of gerar_edicoes(FONTE, texto, casados))
                assert.ok(!textos.some((t) => e.inicio < t.fim && e.fim > t.inicio), JSON.stringify(e));
        });
    }

    test('o atual deixa de recusar o arquivo com "\\"" antes de um SQL em várias linhas', () => {
        const texto = junta('aAspas = "\\"";', 'Cur_X.SQL "select A \\', '  from T";');
        assert.throws(() => atual(texto), /Divergencia/);
        assert.strictEqual(sem_sql("atual", texto).texto, texto);
    });
});
