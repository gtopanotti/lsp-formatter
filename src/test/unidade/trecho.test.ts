import * as assert from "assert";
import { Formatador, formatar } from "../../parsers/formatar";
import { CodigoRecusado, OpcoesDoTrecho, formatar_trecho } from "../../parsers/formatar_trecho";
import { analisar } from "../../sintaxe/analisar";
import { conferir_tokens } from "../../sintaxe/conferir";
import { funcao_no_cursor } from "../../sintaxe/trecho";

const junta = (...linhas: string[]) => linhas.join("\n");

/* Preenchimento até a "\", com a largura mínima de 100 */
const barra = (linha: string) => linha.padEnd(100) + "\\";

/* A seleção vai do primeiro "[[" ao "]]" */
function ler_selecao(marcado: string) {
    const inicio = marcado.indexOf("[[");
    const fim = marcado.indexOf("]]") - 2;
    assert.ok(inicio >= 0 && fim >= inicio, "faltam as marcas da seleção");
    return { texto: marcado.replace("[[", "").replace("]]", ""), selecao: { inicio, fim } };
}

for (const formatador of ["atual", "novo"] as Formatador[]) {
    const opcoes = (mais: Partial<OpcoesDoTrecho> = {}): OpcoesDoTrecho => ({
        formatador,
        eol: "\n",
        tamanho_tab: 4,
        ...mais,
    });
    const formatado = (marcado: string, mais?: Partial<OpcoesDoTrecho>) => {
        const { texto, selecao } = ler_selecao(marcado);
        return formatar_trecho(texto, selecao, opcoes(mais)).texto;
    };
    const recusa = (marcado: string, motivo: RegExp, mais?: Partial<OpcoesDoTrecho>) =>
        assert.throws(
            () => formatado(marcado, mais),
            (e: Error) => e instanceof CodigoRecusado && motivo.test(e.message)
        );

    suite(`Formatar a seleção, formatador ${formatador}: o que entra (F5)`, () => {
        test("só os comandos que a seleção toca, inteiros", () => {
            assert.strictEqual(formatado("nA=1;\nnB[[=2;\nn]]C=3;\nnD=4;"), "nA=1;\nnB = 2;\nnC = 3;\nnD=4;");
            // * Até o começo da linha seguinte, como ao selecionar pela margem
            assert.strictEqual(formatado("nA=1;\n[[nB=2;\n]]nC=3;"), "nA=1;\nnB = 2;\nnC=3;");
        });

        test("dentro de um bloco, o resto do bloco não muda", () => {
            assert.strictEqual(
                formatado("Se (nX=1)\n{\n\tnA=1;\n[[nB=2;]]\n\n\n\n\tnC=3;\n}"),
                "Se (nX=1)\n{\n\tnA=1;\n\tnB = 2;\n\n\n\n\tnC=3;\n}"
            );
            assert.strictEqual(formatado("Se (nX=1)\nnA=1;\nSenao\n[[nB=2;]]"), "Se (nX=1)\nnA=1;\nSenao\n\tnB = 2;");
        });

        test("do Se até o meio do Senao vai o comando todo", () => {
            assert.strictEqual(
                formatado("nA=1;\nSe (n[[X=1) nB=2;\nSen]]ao nC=3;\nnD=4;"),
                "nA=1;\nSe(nX = 1)\n\tnB = 2;\nSenao \n\tnC = 3;\nnD=4;"
            );
        });

        test("do corpo de um Se até depois dele, também", () => {
            assert.strictEqual(
                formatado("Se (nX=1) {\n nA=1;\n n[[B=2;\n}\nnC=]]3;\nnD=4;"),
                "Se(nX = 1)\n{\n\tnA = 1;\n\tnB = 2;\n}\nnC = 3;\nnD=4;"
            );
        });

        test("quem divide a linha com o comando entra junto", () => {
            assert.strictEqual(formatado("nA=1; [[nB=2;]] @ dois  @\nnC=3;"), "nA = 1;\nnB = 2; @ dois  @\nnC=3;");
            assert.strictEqual(formatado("Se (nX=1) [[nB=2;]]\nnC=3;"), "Se(nX = 1)\n\tnB = 2;\nnC=3;");
        });

        test("meio de um SQL em várias linhas: o comando todo", () => {
            assert.strictEqual(
                formatado(junta("nA=1;", 'Cur_X.SQL "select A \\', " from T [[\\", "wh]]ere C = 1\";", "nB=2;")),
                junta(
                    "nA=1;",
                    barra('Cur_X.SQL "SELECT'),
                    barra("               A"),
                    barra("           FROM"),
                    barra("               T"),
                    barra("           WHERE"),
                    '               C = 1";',
                    "nB=2;"
                )
            );
        });

        test("sem mexer no SQL, só o código em volta dele (F4)", () => {
            const sem_sql = { formatar_sql: false };
            const sql = junta('"select A \\', "\t from T \\", 'where C = 1"');
            const com_marca = sql.replace("from", "[[fr]]om");
            assert.strictEqual(formatado(`nA=1;\nCur_X.SQL   ${com_marca} ;\nnB=2;`, sem_sql), `nA=1;\nCur_X.SQL ${sql};\nnB=2;`);
            assert.strictEqual(
                formatado(`Se (nX=1)\n{\n    nA=1;\nExecSql ${com_marca};\n}`, { ...sem_sql, so_as_linhas: true }),
                `Se (nX=1)\n{\n    nA=1;\n    ExecSql ${sql};\n}`
            );
        });

        test("comentário: inteiro, e só ele", () => {
            assert.strictEqual(
                formatado("{\nnA=1;\n/* u[[m\n   do]]is */\nnB=2;\n}"),
                "{\nnA=1;\n/* um\n   dois */\nnB=2;\n}"
            );
            assert.strictEqual(formatado("{\n\tnA=1;\n@ u[[]]m @\n\tnB=2;\n}"), "{\n\tnA=1;\n\t@ um @\n\tnB=2;\n}");
        });

        test("em branco, nada", () => {
            for (const fonte of ["nA=1;\n[[  \n\t]]\nnB=2;", "[[]]\nnB=2;", "Se (nX=1)\n{\n[[\n]]nB=2;\n}", "[[]]"])
                assert.strictEqual(formatado(fonte), ler_selecao(fonte).texto, JSON.stringify(fonte));
        });

        test("o arquivo todo é o mesmo que formatar o documento", () => {
            const fonte = "\n\nnA=1;\n\n\n\n  Se (nX=1) nB=2;\n\n";
            const { texto } = formatar(formatador, fonte, "\n", 4);
            assert.strictEqual(formatado(`[[${fonte}]]`), texto);
        });

        test("CRLF", () => {
            assert.strictEqual(
                formatado("nA=1;\r\nSe (nX[[=1) nB=2;\r]]\nnC=3;\r\n", { eol: "\r\n" }),
                "nA=1;\r\nSe(nX = 1)\r\n\tnB = 2;\r\nnC=3;\r\n"
            );
        });

        test("de novo, não muda nada", () => {
            const uma_vez = formatado("Se (nX=1)\n  {\n  nA=1;\n  [[Se (nX=2) nB=2; nC=3;]]\n  nD=4;\n  }");
            const inicio = uma_vez.indexOf("Se(nX = 2)");
            const fim = uma_vez.indexOf("nC = 3;") + 7;
            assert.deepStrictEqual(formatar_trecho(uma_vez, { inicio, fim }, opcoes()).edicoes, []);
        });
    });

    suite(`Formatar a seleção, formatador ${formatador}: indentação (F5)`, () => {
        test("a dos vizinhos, quando não é a que o formatador daria", () => {
            assert.strictEqual(
                formatado("Se (nX=1)\n{\n  nA=1;\n[[Se (nX=2) { nB=2; }]]\n  nC=3;\n}"),
                "Se (nX=1)\n{\n  nA=1;\n  Se(nX = 2)\n  {\n      nB = 2;\n  }\n  nC=3;\n}"
            );
        });

        test("com os mesmos espaços ou tabulações deles", () => {
            assert.strictEqual(formatado("{\n    nA=1;\n[[nB=2;]]\n}"), "{\n    nA=1;\n    nB = 2;\n}");
            assert.strictEqual(formatado("{\n\tnA=1;\n[[nB=2;]]\n}"), "{\n\tnA=1;\n\tnB = 2;\n}");
        });

        test("um vizinho torto não leva o trecho junto", () => {
            assert.strictEqual(formatado("nA=1;\n   nB=2;\n[[nC=3;]]"), "nA=1;\n   nB=2;\nnC = 3;");
            assert.strictEqual(formatado("nA=1;\n   [[nB=2;]]\nnC=3;"), "nA=1;\nnB = 2;\nnC=3;");
        });

        test("os dois ao lado valem mais do que a maioria", () => {
            assert.strictEqual(
                formatado("{\nnA=1;\nnB=2;\nnC=3;\n  nD=4;\n[[nE=5;]]\n  nF=6;\n}"),
                "{\nnA=1;\nnB=2;\nnC=3;\n  nD=4;\n  nE = 5;\n  nF=6;\n}"
            );
        });

        test("sem vizinhos, um nível dentro do comando de fora", () => {
            assert.strictEqual(formatado("{\n  Se (nX=1)\n  {\n[[nB=2;]]\n  }\n}"), "{\n  Se (nX=1)\n  {\n      nB = 2;\n  }\n}");
        });

        test("o SQL acompanha", () => {
            assert.strictEqual(
                formatado('{\n  nA=1;\n[[ExecSql "update T set A = 1 where B = 2";]]\n}'),
                junta(
                    "{",
                    "  nA=1;",
                    barra('  ExecSql "UPDATE'),
                    barra("               T"),
                    barra("           SET"),
                    barra("               A = 1"),
                    barra("           WHERE"),
                    '               B = 2";',
                    "}"
                )
            );
        });
    });

    suite(`Formatar a seleção, formatador ${formatador}: código com erro (F5)`, () => {
        test("erro em outro lugar não impede", () => {
            assert.strictEqual(formatado("nX = ;\n[[nA=1;]]\nSe (nY"), "nX = ;\nnA = 1;\nSe (nY");
            assert.strictEqual(
                formatado("Funcao A();\n{\nSe (nX=1) {\n}\nFuncao B();\n{\n[[nB=2;]]\n}"),
                "Funcao A();\n{\nSe (nX=1) {\n}\nFuncao B();\n{\n\tnB = 2;\n}"
            );
        });

        test("erro no trecho impede, e a mensagem diz a linha dele", () => {
            recusa("nA=1;\n[[nB=(2;]]", /^Esperando "\)" \(linha 2\)$/);
            recusa("nA=1;\nSe (nX=1)\n{\n[[nB=2;\n}\nnC=;]]", /\(linha 6\)$/);
        });

        test("bloco fora do lugar em volta do trecho impede", () => {
            recusa("Se (nX=1)\n{\n[[nB=2;]]\nnC=3;", /^"\{" sem fechar \(linha 2\)$/);
            recusa("Se (nX=1)\n[[nB=2;]]\nnC=3;\n}", /^"\}" não era esperado aqui \(linha 4\)$/);
            // * Mas não o de uma função que vem depois
            assert.strictEqual(formatado("[[nB=2;]]\nFuncao A();\n{\n}\n}"), "nB = 2;\nFuncao A();\n{\n}\n}");
        });

        test("cortado em qualquer ponto: formata sem mudar o código ou diz onde está o erro", () => {
            const fonte = junta(
                "Definir Alfa aX[10]; @ nome @",
                'Cur_X.SQL "select A, B \\',
                '  from T where C = :nX";',
                "Se ((nX=1) E (nY=2)) Inicio",
                "  /* um",
                "  dois */ nX=2;",
                "Fim Senao Se (nX=3) { nX=4; }",
                "Funcao Calcular(Numero nA); { Enquanto (nA<3) nA++; }"
            );
            for (let fim = 0; fim <= fonte.length; fim += 3)
                for (let inicio = 0; inicio <= fim; inicio += 17) {
                    const texto = fonte.slice(0, fim);
                    for (const so_as_linhas of [false, true])
                        try {
                            conferir_tokens(texto, formatar_trecho(texto, { inicio, fim }, opcoes({ so_as_linhas })).texto);
                        } catch (e) {
                            assert.match(e.message, /\(linha \d+\)$|\(\d+:\d+\)$|selecione ele todo$/, texto);
                        }
                }
        });
    });

    suite(`Formatar a seleção, formatador ${formatador}: só as linhas pedidas (F5)`, () => {
        const so_as_linhas = true;

        test("cabeçalho sem o corpo não mexe no comando de baixo", () => {
            recusa("[[Se (nX=1)]]\nnB = 2;\nnC=3;", /^o comando vai da linha 1 à 2\./, { so_as_linhas });
            recusa("nA=1;\nSe (nX=1) {\nnB=2;\n[[}]]", /^o comando vai da linha 2 à 4\./, { so_as_linhas });
        });

        test("se o resto do comando já está formatado, formata", () => {
            assert.strictEqual(
                formatado("[[Se (nX=1)  ]]\n{\n\tnB = 2;\n}", { so_as_linhas }),
                "Se(nX = 1)\n{\n\tnB = 2;\n}"
            );
        });

        test("se o comando não cabe, formata os de dentro e os vizinhos que cabem (F8)", () => {
            // * O cabeçalho do "Se" fica como está, e o motivo é devolvido
            const { texto, selecao } = ler_selecao("[[nA=1;\nSe (nX=1)\n{\n    nB=2;\n    @ um @\n    nC=3;]]\n    nD=4;\n}\nnE=5;");
            const lido = formatar_trecho(texto, selecao, opcoes({ so_as_linhas }));
            assert.strictEqual(lido.texto, "nA = 1;\nSe (nX=1)\n{\n    nB = 2;\n    @ um @\n    nC = 3;\n    nD=4;\n}\nnE=5;");
            assert.match(lido.recusa.message, /^o comando vai da linha 1 à 8\./);
            // * O fim de um bloco e o que vem depois dele
            assert.strictEqual(
                formatado("Se (nX=1)\n{\nnA=1;\n[[nB=2;\n}\nnC=3;]]", { so_as_linhas }),
                "Se (nX=1)\n{\nnA=1;\nnB = 2;\n}\nnC = 3;"
            );
        });

        test("fica como está o comando que divide a linha com o que não cabe", () => {
            assert.strictEqual(
                formatado("[[Se (nX=1) { nA=1;\nnB=2;\nnC=3; }]]\nSenao\nnD=4;", { so_as_linhas }),
                "Se (nX=1) { nA=1;\nnB = 2;\nnC=3; }\nSenao\nnD=4;"
            );
            recusa("[[Se (nX=1) { nA=1;]]\nnB=2; }", /^o comando vai da linha 1 à 2\./, { so_as_linhas });
        });

        test("com erro nas linhas pedidas, nada muda", () => {
            recusa("[[nA=1;\nnB=;]]\nnC=3;", /\(linha 2\)$/, { so_as_linhas });
            // * Fora delas, só impede o comando em que está
            assert.strictEqual(
                formatado("Se (nX=1)\n{\n[[nA=1;]]\nnB=;\n}", { so_as_linhas }),
                "Se (nX=1)\n{\nnA = 1;\nnB=;\n}"
            );
        });

        test("completa o comando que não tem outros dentro", () => {
            assert.strictEqual(
                formatado('nA=1;\nExecSql "update T \\\n[[set A = 1]] \\\nwhere B = 2";', { so_as_linhas }),
                junta(
                    "nA=1;",
                    barra('ExecSql "UPDATE'),
                    barra("             T"),
                    barra("         SET"),
                    barra("             A = 1"),
                    barra("         WHERE"),
                    '             B = 2";'
                )
            );
        });
    });
}

suite("Formatar a seleção: o que o formatador atual não lê (F5)", () => {
    const opcoes: OpcoesDoTrecho = { formatador: "atual", eol: "\n", tamanho_tab: 4 };

    test("fora do trecho não atrapalha; dentro, o erro sai com a posição no documento", () => {
        const fonte = "nA=1;\nSe (nX=1)\n{\n\tnY=nX*-1;\n\tnB=2;\n}";
        const em = (trecho: string) => {
            const inicio = fonte.indexOf(trecho);
            return formatar_trecho(fonte, { inicio, fim: inicio + trecho.length }, opcoes).texto;
        };
        assert.throws(() => formatar("atual", fonte, "\n", 4));
        assert.strictEqual(em("nB=2;"), fonte.replace("nB=2;", "nB = 2;"));
        assert.throws(
            () => em("nY=nX*-1;"),
            (e: Error) => !(e instanceof CodigoRecusado) && /\(4:\d+\)$/.test(e.message)
        );
    });

    test('";" depois de um espaço, no fim do texto', () => {
        assert.strictEqual(formatar("atual", "Calcular(nA) ;", "\n", 4).texto, "Calcular(nA);");
    });
});

suite("Função em que o cursor está (F5)", () => {
    const fonte = junta(
        "nA = 1;",
        "  Funcao A(); @ um @",
        "  {",
        "  }",
        "Se (nX = 1)",
        "{",
        "Funcao B(); { nB = 2; }",
        "}"
    );
    const no_cursor = (trecho: string) =>
        funcao_no_cursor(fonte, analisar(fonte), fonte.indexOf(trecho))?.assinatura.nome?.texto;

    test("em qualquer lugar das linhas dela, inclusive dentro de um Se", () => {
        for (const trecho of ["  Funcao A", "@ um", "  }\nSe"]) assert.strictEqual(no_cursor(trecho), "A", trecho);
        for (const trecho of ["Funcao B", "nB"]) assert.strictEqual(no_cursor(trecho), "B", trecho);
        for (const trecho of ["nA", "Se (", "{\nFuncao B"]) assert.strictEqual(no_cursor(trecho), undefined, trecho);
    });
});
