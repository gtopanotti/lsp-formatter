import * as assert from "assert";
import { formatar } from "../../parsers/formatar";
import { ler_tokens } from "../../sintaxe/tokens";

const atual = (texto: string, tamanho_tab = 4) =>
    formatar("atual", texto, texto.includes("\r\n") ? "\r\n" : "\n", tamanho_tab).texto;
const novo = (texto: string) => formatar("novo", texto, "\n", 4).texto;
const junta = (...linhas: string[]) => linhas.join("\n");

/* A saída esperada, que tem de sair igual do formatador novo e continuar igual ao formatar de novo */
function formata(texto: string, ...saida: string[]) {
    assert.strictEqual(atual(texto), junta(...saida));
    assert.strictEqual(novo(texto), junta(...saida));
    assert.strictEqual(atual(junta(...saida)), junta(...saida));
}

suite("Formatador atual: comandos", () => {
    test("atribuição e operadores", () => {
        formata("nX=1+2*3;nX=(1+2)*3;", "nX = 1 + 2 * 3;", "nX = (1 + 2) * 3;");
        formata("nX++;nY=nX-1.5;aX=(\"a\")+aY;", "nX++;", "nY = nX - 1.5;", 'aX = ("a") + aY;');
        formata("tPos[nX+1].aNome[2]=\"a\";", 'tPos[nX + 1].aNome[2] = "a";');
        formata("aX=\"a\"+\n\"b\";", 'aX = "a" + "b";');
    });

    test("Se, Senao e o Se colado no Senao", () => {
        formata("se(nX=1)nY=2;senao nY=3;", "Se(nX = 1)", "\tnY = 2;", "Senao ", "\tnY = 3;");
        formata(
            "SE ((nX=1)e(nY<>2)OU(nZ>=3)) {nY=2;} senao se (nX=2) inicio nY=3; fim SENAO {}",
            "Se((nX = 1) e (nY <> 2) OU (nZ >= 3))",
            "{",
            "\tnY = 2;",
            "}",
            "Senao Se(nX = 2)",
            "Inicio",
            "\tnY = 3;",
            "Fim;",
            "Senao ",
            "{",
            "}"
        );
    });

    test("o Senao é do Se mais próximo", () => {
        const saida = ["Se(nA = 1)", "\tSe(nB = 1)", "\t\tnX = 1;", "\tSenao ", "\t\tnX = 2;", "nX = 3;"];
        formata("se(nA=1) se(nB=1) nX=1; senao nX=2; nX=3;", ...saida);
    });

    test("laços", () => {
        formata(
            "enquanto(nX<3){nX++;continue;}para(nX=0;nX<3;nX++)pare;",
            "Enquanto(nX < 3)",
            "{",
            "\tnX++;",
            "\tContinue;",
            "}",
            "Para(nX = 0; nX < 3; nX++) ",
            "\tPare;"
        );
    });

    test("definições: a tabela, a atribuição na mesma linha, o tipo de web service", () => {
        formata(
            "definir tabela tPos[4]={numero nPos;alfa aNome[2];};definir numero nX;nX=0;\ndefinir sFrete.Calcular wE;",
            "Definir Tabela tPos[4] =",
            "{",
            "\tNumero nPos;",
            "\tAlfa aNome[2];",
            "};",
            "Definir Numero nX; nX = 0;",
            "Definir sFrete.Calcular wE;"
        );
    });

    test("função, regra, rótulo e VaPara", () => {
        formata(
            "funcao Somar(numero nA,alfa aB);{regra 10;vapara Fim_Regra;Fim_Regra:nA=1;}",
            "Funcao Somar(Numero nA, Alfa aB);",
            "{",
            "\tRegra 10;",
            "\tVaPara  Fim_Regra;",
            "\tFim_Regra:",
            "\tnA = 1;",
            "}"
        );
    });

    test("cursor, e o ; que falta depois do AbrirCursor() e do Fim", () => {
        formata(
            "Cur_X.AbrirCursor()\nenquanto(Cur_X.Achou)inicio aX=Cur_X.Nome;Cur_X.Proximo();fim\nCur_X.FecharCursor();",
            "Cur_X.AbrirCursor();",
            "Enquanto(Cur_X.Achou)",
            "Inicio",
            "\taX = Cur_X.Nome;",
            "\tCur_X.Proximo();",
            "Fim;",
            "Cur_X.FecharCursor();"
        );
    });

    test("comentários e linhas em branco: até uma entre dois comandos", () => {
        formata(
            "@ um @\nnX=1; @ dois @\n@ aberto\n\n\n\nnX=2;\n/* a\n     b */ se(nX=1)@ três @ nX=3;",
            "@ um @",
            "nX = 1; @ dois @",
            "@ aberto",
            "",
            "nX = 2;",
            "/* a",
            "     b */",
            "Se(nX = 1) @ três @",
            "\tnX = 3;"
        );
        assert.strictEqual(atual(""), "");
        assert.strictEqual(atual(" \n\n "), "");
    });
});

suite("Formatador atual: método dentro de uma expressão", () => {
    // * Antes, o "(" era lido como chamada do comando inteiro, e não do "wsX.Metodo"
    test("na atribuição, em qualquer posição da conta", () => {
        formata("aX=wsX.Metodo(nY);", "aX = wsX.Metodo(nY);");
        formata("nT=lX.Primeiro();", "nT = lX.Primeiro();");
        formata("nT=lX.Primeiro()+1;", "nT = lX.Primeiro() + 1;");
        formata("nT=2*lX.Valor(nA,1)+Truncar(nB);", "nT = 2 * lX.Valor(nA, 1) + Truncar(nB);");
        formata("aX=wsX.Itens.Linha[1].Ler(nY,\"a\");", 'aX = wsX.Itens.Linha[1].Ler(nY, "a");');
    });

    test("na condição e no argumento de outra chamada", () => {
        formata("se(lX.Valor(1)>2)nY=1;", "Se(lX.Valor(1) > 2)", "\tnY = 1;");
        formata("enquanto((lX.Proximo())e(nA=1))nY++;", "Enquanto((lX.Proximo()) e (nA = 1))", "\tnY++;");
        formata("Calcular(lX.Valor(1)+2,wsX.Ler(aB));", "Calcular(lX.Valor(1) + 2, wsX.Ler(aB));");
    });

    test("no comando sozinho, como antes, com e sem o ;", () => {
        formata("wsX.Executar(nY);lX.Primeiro();", "wsX.Executar(nY);", "lX.Primeiro();");
        assert.throws(() => atual("aX = wsX.Metodo(nY)\nnZ = 1;"), /^Error: Esperando ponto e virgula \(\d+:\d+\)$/);
    });

    test("nenhuma chamada dá a mensagem interna do JavaScript", () => {
        for (const texto of ["wsX.Ler(1)(2);", "aX = wsX.Ler(1)(2);", "(nX + 1)(2);", '"a"(1);', "nX = 1(2);", "aX = wsX.Ler(;"])
            try {
                atual(texto);
            } catch (e) {
                assert.match(e.message, /\(\d+:\d+\)$/, texto);
            }
    });
});

suite("Formatador atual: textos e SQL", () => {
    /* Preenchimento até a "\", com a largura mínima de 100 */
    const barra = (linha: string) => linha.padEnd(100) + "\\";

    test("SQL formatado, alinhado com as aspas, com a \\ na mesma coluna", () => {
        // * A linha do comando começa com uma tabulação, que conta como 4 colunas
        const primeira = (linha: string) => `\t${linha.padEnd(96)}\\`;
        formata(
            '{Cur_X.SQL"select A, B from T where C = :nX";execsql "delete from T";ExecSqlEx("update T set A = 1",nE,aE);}',
            "{",
            primeira('Cur_X.SQL "SELECT'),
            barra("                   A,"),
            barra("                   B"),
            barra("               FROM"),
            barra("                   T"),
            barra("               WHERE"),
            '                   C = :nX";',
            '\tExecSql "DELETE FROM T";',
            primeira('ExecSqlEx("UPDATE'),
            barra("                   T"),
            barra("               SET"),
            '                   A = 1", nE, aE);',
            "}"
        );
    });

    test("SQL que o PSQLParser não lê, ou que sairia com outros caracteres, fica como está", () => {
        for (const sql of ["select A from T where", "with X as (select 1 from T) select A from X", "select A as \\\"Nome\\\" from T"])
            formata(`ExecSql "${sql}";`, `ExecSql "${sql}";`);
    });

    test("texto comum: conteúdo igual, só a \\ alinhada", () => {
        formata('aX="Total:   10  ";', 'aX = "Total:   10  ";');
        assert.strictEqual(atual('aX="um \\\n  dois";'), junta('aX = "um ' + " ".repeat(97) + "\\", '  dois";'));
    });

    test("CRLF e outra tabulação", () => {
        const texto = 'se(nX=1){ExecSql "delete from T where A = 1";}';
        const saida = (tab: number) => [
            "Se(nX = 1)",
            "{",
            `\t${'ExecSql "DELETE FROM T'.padEnd(100 - tab)}\\`,
            barra(" ".repeat(9 + tab) + "WHERE"),
            " ".repeat(9 + tab + tab) + 'A = 1";',
            "}",
        ];
        assert.strictEqual(atual(texto + "\r\n"), saida(4).join("\r\n"));
        assert.strictEqual(atual(texto, 2), saida(2).join("\n"));
    });
});

suite("Formatador atual: o que ele recusa", () => {
    const recusa = (texto: string, mensagem: string) =>
        assert.throws(() => atual(texto), (e: Error) => e.message === mensagem || assert.fail(`${texto}: ${e.message}`));

    test("erro de sintaxe, com a linha e a coluna", () => {
        recusa("nX = 1;\nnY = 1 nZ = 2;", "Esperando ponto e virgula (2:7)");
        recusa("nX = (1;", 'Esperando pontuação: ")" (1:7)');
        recusa("nX = ;", 'Char ou token inesperado: ";" (1:6)');
        recusa("Se (nX = 1) nY = 1; }", 'Char ou token inesperado: "}" (1:21)');
        recusa("Definir;", "Esperando tipo (1:7)");
        recusa("ExecSql 1;", "Esperado string (1:7)");
        recusa("Para nX = 1;", "Esperando ( (1:4)");
        recusa("nX = $1;", "Não foi possivel lidar com o char: $ (1:5)");
    });

    test("defeito conhecido: recusa código certo, que o novo formata", () => {
        for (const texto of ["nX=-1;", "nX = 1;;", 'aX = "a" + @ c @\n"b";']) {
            assert.throws(() => atual(texto), texto);
            assert.doesNotThrow(() => novo(texto), texto);
        }
    });
});

suite("Formatador atual: defeitos conhecidos na saída", () => {
    const codigo = (texto: string) => ler_tokens(texto).map((t) => t.texto).join(" ").trim();

    test("defeito conhecido: a condição sem parênteses cola no Se, e o código muda", () => {
        const texto = "Se nX = 1 nY = 2;";
        assert.strictEqual(atual(texto), "SenX = 1\n\tnY = 2;");
        assert.notStrictEqual(codigo(atual(texto)), codigo(texto));
        assert.strictEqual(codigo(novo(texto)), codigo(texto));
    });

    test("defeito conhecido: os parênteses dobrados somem", () => {
        assert.strictEqual(atual("Se (((nX = 1))) nY = 2;"), "Se(nX = 1)\n\tnY = 2;");
    });

    test("defeito conhecido: '' nas colunas de um SELECT vira dois literais, e 1E5 vira 1 E5", () => {
        assert.match(atual("ExecSql \"select 'a''b' from T\";"), /\n +'a' 'b' +\\\n/);
        assert.match(atual('ExecSql "select 1E5 from T";'), /\n +1 E5 +\\\n/);
        // * Onde não cabe um apelido de coluna, o PSQLParser não lê, e o SQL fica como está
        for (const sql of ["update T set A = 'a''b'", "select A from T where B = 1E5"])
            assert.strictEqual(atual(`ExecSql "${sql}";`), `ExecSql "${sql}";`);
    });

    test("defeito conhecido: o laço que é o comando único do Se perde a indentação", () => {
        assert.strictEqual(
            atual("Se (nA = 1) Enquanto (nB = 1) { nX = 1; } Senao nX = 2;"),
            junta("Se(nA = 1)", "\tEnquanto(nB = 1)", "{", "\tnX = 1;", "}", "Senao ", "nX = 2;")
        );
    });

    test("defeito conhecido: no ExecSqlEx de uma atribuição, o SQL não conta o que vem antes dele", () => {
        const colunas = (texto: string) => atual(texto).split("\n").map((l) => l.search(/\S/));
        const sql = 'ExecSqlEx("select A from T", nE, aE);';
        assert.deepStrictEqual(colunas(`nX = ${sql}`), colunas(sql));
    });
});
