import * as assert from "assert";
import * as vscode from "vscode";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function abrir(conteudo: string): Promise<vscode.TextEditor> {
    const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: conteudo });
    const editor = await vscode.window.showTextDocument(doc);
    editor.options = { insertSpaces: true, tabSize: 4 };
    const fim = doc.lineAt(doc.lineCount - 1).range.end;
    editor.selection = new vscode.Selection(fim, fim);
    await esperar(100);
    return editor;
}

/* Digita caractere por caractere, como no teclado, com pausa entre as teclas: o VS Code só
 * reindenta ao digitar numa linha já colorida, e a coloração é assíncrona. Sem a pausa,
 * nenhuma regra de indentação ao digitar roda, nem a do "}". */
async function digitar(texto: string) {
    for (const ch of texto) {
        await vscode.commands.executeCommand("type", { text: ch });
        await esperar(60);
    }
}

function linha(editor: vscode.TextEditor, n: number) {
    return editor.document.lineAt(n).text;
}

/* Sem valor, volta ao padrão */
const usar_formatador = (valor?: "atual" | "novo") =>
    vscode.workspace.getConfiguration("lsp").update("formatador", valor, vscode.ConfigurationTarget.Global);

suite("Indentação ao digitar (G4)", () => {
    test("Se (...) + Enter indenta; Inicio volta para o nível do Se; Fim também", async () => {
        const ed = await abrir("Se (nX = 1)");
        await digitar("\n");
        assert.strictEqual(linha(ed, 1), "    ");
        await digitar("Inicio");
        assert.strictEqual(linha(ed, 1), "Inicio");
        await digitar("\n");
        assert.strictEqual(linha(ed, 2), "    ");
        await digitar("nY = 2;\n");
        assert.strictEqual(linha(ed, 3), "    ");
        await digitar("Fim;");
        assert.strictEqual(linha(ed, 3), "Fim;");
    });

    test("comando único depois de Se (...): a linha seguinte volta ao nível do Se", async () => {
        const ed = await abrir("    Se (nX = 1)");
        await digitar("\nnY = 2;\n");
        assert.strictEqual(linha(ed, 1), "        nY = 2;");
        assert.strictEqual(linha(ed, 2), "    ");
    });

    test("{ na linha de baixo do Se volta para o nível do Se", async () => {
        const ed = await abrir("Se (nX = 1)");
        await digitar("\n{");
        assert.ok(linha(ed, 1).startsWith("{"), JSON.stringify(linha(ed, 1)));
    });

    test("comando único depois de Senao: a linha seguinte volta ao nível do Senao", async () => {
        const ed = await abrir("Senao");
        await digitar("\nnY = 2;\nnZ = 3;");
        assert.strictEqual(linha(ed, 1), "    nY = 2;");
        assert.strictEqual(linha(ed, 2), "nZ = 3;");
    });

    test("Senao, Senao Se, Enquanto e Para indentam a linha seguinte", async () => {
        for (const cmd of ["Senao", "Senao Se (nX = 2)", "Enquanto (Cur_X.Achou)", "Para (i = 0; i < 3; i++)"]) {
            const ed = await abrir(cmd);
            await digitar("\n");
            assert.strictEqual(linha(ed, 1), "    ", cmd);
        }
    });

    test("Funcao X(); + Inicio indenta o corpo", async () => {
        const ed = await abrir("Funcao Calcular();");
        await digitar("\nInicio\n");
        assert.strictEqual(linha(ed, 1), "Inicio");
        assert.strictEqual(linha(ed, 2), "    ");
    });
});

suite("Formatador (F1)", () => {
    const opcoes = { tabSize: 4, insertSpaces: false };

    async function formatarDocumento(doc: vscode.TextDocument) {
        const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
            "vscode.executeFormatDocumentProvider",
            doc.uri,
            opcoes
        );
        assert.ok(edits && edits.length, "o formatador não devolveu alterações");
        const we = new vscode.WorkspaceEdit();
        we.set(doc.uri, edits);
        await vscode.workspace.applyEdit(we);
    }

    test("formata um documento que não é o do editor ativo", async () => {
        await abrir("nA=1;\nnB=2;\nnC=3;");
        const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: "Se (nX = 1)\nnY=2;" });
        await formatarDocumento(doc);
        assert.strictEqual(doc.getText(), "Se(nX = 1)\n\tnY = 2;");
    });

    test("formata sem nenhum editor aberto", async () => {
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: "Se (nX = 1)\nnY=2;" });
        await formatarDocumento(doc);
        assert.strictEqual(doc.getText(), "Se(nX = 1)\n\tnY = 2;");
    });

    test("formata o documento ativo mantendo o cursor no mesmo comando", async () => {
        const ed = await abrir("nX=1;\nSe(nX=1){nY=2;}");
        const p = new vscode.Position(1, 10); // * no "nY"
        ed.selection = new vscode.Selection(p, p);
        await formatarDocumento(ed.document);
        assert.strictEqual(ed.document.getText(), "nX = 1;\nSe(nX = 1)\n{\n\tnY = 2;\n}");
        assert.strictEqual(ed.selection.active.line, 3);
    });
});

for (const formatador of ["atual", "novo"] as const)
    suite(`Formatador ${formatador}: cursores e edições (A3)`, () => {
        suiteSetup(() => usar_formatador(formatador));
        suiteTeardown(async () => {
            await usar_formatador();
            // * Com o editor dividido e a janela sem foco, o editor ativo da extensão continua sendo o de uma das metades,
            // * e os comandos dos testes seguintes agiriam nele
            await vscode.commands.executeCommand("workbench.action.joinAllGroups");
        });

        const pos = (l: number, c: number) => new vscode.Selection(l, c, l, c);
        const linhas = (ed: vscode.TextEditor) => ed.selections.map((s) => s.active.line);

        async function abrirEm(doc: vscode.TextDocument, viewColumn: vscode.ViewColumn) {
            const editor = await vscode.window.showTextDocument(doc, { viewColumn, preview: false });
            editor.options = { insertSpaces: false, tabSize: 4 };
            return editor;
        }

        /* Pelo comando do editor, e não pelo provider: quem mexe nos cursores é o VS Code ao aplicar */
        async function formatarEditor() {
            await esperar(200);
            await vscode.commands.executeCommand("editor.action.formatDocument");
            await esperar(200);
        }

        test("não mexe em documento já formatado e, no resto, só na linha que mudou", async () => {
            const editar = async (content: string) => {
                const doc = await vscode.workspace.openTextDocument({ language: "lsp", content });
                const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
                    "vscode.executeFormatDocumentProvider",
                    doc.uri,
                    { tabSize: 4, insertSpaces: false }
                );
                return (edits || []).map((e) => [e.range.start.line, e.range.end.line, e.newText]);
            };
            assert.deepStrictEqual(await editar("nA = 1;\nnB = 2;\nnC = 3;"), []);
            assert.deepStrictEqual(await editar("nA = 1;\nnB= 2;\nnC = 3;"), [[1, 1, " "]]);
        });

        test("mantém todos os cursores, a seleção e a outra metade do editor dividido", async () => {
            const content = "nX=1;\nSe(nX=1){nY=2;}\nnZ=3;\nnW=4;";
            const doc = await vscode.workspace.openTextDocument({ language: "lsp", content });
            const metade = await abrirEm(doc, vscode.ViewColumn.Two);
            const ed = await abrirEm(doc, vscode.ViewColumn.One);
            ed.selections = [pos(1, 9), pos(0, 0), new vscode.Selection(2, 0, 3, 0)]; // * "nY", "nX", "nZ" até "nW"
            metade.selection = pos(3, 0);
            await formatarEditor();

            assert.strictEqual(doc.getText(), "nX = 1;\nSe(nX = 1)\n{\n\tnY = 2;\n}\nnZ = 3;\nnW = 4;");
            assert.deepStrictEqual(linhas(ed), [3, 0, 6]);
            assert.strictEqual(ed.selections[2].anchor.line, 5);
            assert.deepStrictEqual(linhas(metade), [6]);
        });

        test("mantém os cursores com mais de 1.000 edições, que o VS Code junta em uma", async () => {
            const content = Array.from({ length: 700 }, (_, i) => `Se(nX=${i}){nY=${i};}`).join("\n");
            const doc = await vscode.workspace.openTextDocument({ language: "lsp", content });
            const metade = await abrirEm(doc, vscode.ViewColumn.Two);
            const ed = await abrirEm(doc, vscode.ViewColumn.One);
            ed.selections = [pos(350, 0), pos(10, 0), pos(690, 0)];
            metade.selection = pos(500, 0);
            await formatarEditor();

            // * Cada linha do original vira 4: Se, {, comando e }
            assert.strictEqual(doc.lineCount, 700 * 4);
            assert.deepStrictEqual(linhas(ed), [350 * 4, 10 * 4, 690 * 4]);
            assert.deepStrictEqual(linhas(metade), [500 * 4]);
        });
    });

suite("Formatador novo (A2)", () => {
    teardown(() => usar_formatador());

    async function formatado(content: string) {
        const doc = await vscode.workspace.openTextDocument({ language: "lsp", content });
        const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
            "vscode.executeFormatDocumentProvider",
            doc.uri,
            { tabSize: 4, insertSpaces: false }
        );
        const we = new vscode.WorkspaceEdit();
        we.set(doc.uri, edits || []);
        await vscode.workspace.applyEdit(we);
        return doc.getText();
    }

    const fonte = "Se (nX>-1)\nnY=2 + @ dois @\n3;";

    test("o padrão é o atual, que recusa e não altera nada", async () => {
        assert.strictEqual(vscode.workspace.getConfiguration("lsp").get("formatador"), "atual");
        assert.strictEqual(await formatado(fonte), fonte);
    });

    test("com a configuração, formata o que o atual recusa", async () => {
        await usar_formatador("novo");
        assert.strictEqual(await formatado(fonte), "Se(nX > -1)\n\tnY = 2 + @ dois @\n\t\t3;");
        const com_erro = "Se (nX>-1 {\nnY=2;";
        assert.strictEqual(await formatado(com_erro), com_erro);
    });
});

suite("Estrutura do código", () => {
    test("comentário @ sem fechar não esconde as funções (G1)", async () => {
        const doc = await vscode.workspace.openTextDocument({
            language: "lsp",
            content: "@ digitando\nFuncao Calcular();\nInicio\n  nX = 1; @ ok @\nFim;\nFuncao Outra(); { nY = 1; }",
        });
        const simbolos = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
            "vscode.executeDocumentSymbolProvider",
            doc.uri
        );
        assert.deepStrictEqual(simbolos.map((s) => s.name), ["Calcular", "Outra"]);
    });

    test("variáveis e cursores com o tipo do VS Code, dentro da função em que foram declarados (E1)", async () => {
        const doc = await vscode.workspace.openTextDocument({
            language: "lsp",
            content: [
                "Definir Alfa C_aUrl[50];",
                "Definir interno.com.empresa.Gravar wsCli;",
                "Funcao Calcular();",
                "Inicio",
                "  Definir Numero nX;",
                "  Definir Lista lItens;",
                "  Definir Cursor Cur_Cli;",
                '  Cur_Cli.SQL "SELECT NOME FROM CLIENTE, CIDADE";',
                "  Se (nX = 1)", // * ainda sem o corpo, como ao digitar
                "Fim;",
                "FimRegra:",
            ].join("\n"),
        });
        const simbolos = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
            "vscode.executeDocumentSymbolProvider",
            doc.uri
        );
        const resumo = (s: vscode.DocumentSymbol) => [s.name, s.detail, vscode.SymbolKind[s.kind]].join(" | ");
        assert.deepStrictEqual(simbolos.map(resumo), [
            "C_aUrl | Alfa[50] | Constant",
            "wsCli | interno.com.empresa.Gravar | Interface",
            "Calcular | () | Function",
            "FimRegra |  | Key",
        ]);
        assert.deepStrictEqual(simbolos[2].children.map(resumo), [
            "nX | Numero | Variable",
            "lItens | Lista | Array",
            "Cur_Cli | CLIENTE, CIDADE | Struct",
        ]);
    });
});

suite("Ir para a definição da função (E2)", () => {
    /* Linhas de destino ao pedir a definição no meio da n-ésima ocorrência do nome */
    async function destinos(fonte: string, nome: string, ocorrencia: number) {
        const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: fonte });
        let offset = -1;
        for (let i = 0; i < ocorrencia; i++) offset = fonte.indexOf(nome, offset + 1);
        assert.ok(offset >= 0, `não achei ${nome} no fonte`);
        const links = await vscode.commands.executeCommand<vscode.LocationLink[]>(
            "vscode.executeDefinitionProvider",
            doc.uri,
            doc.positionAt(offset + 1)
        );
        return links.map((l) => {
            assert.strictEqual(l.targetUri.toString(), doc.uri.toString());
            return l.targetSelectionRange.start.line;
        });
    }

    const fonte = [
        "Definir Funcao Calcular(Numero pVal);",
        "Definir Funcao Externa();",
        "CALCULAR(1);",
        "Externa();",
        '@ Calcular(1) @ aX = "Calcular(1)";',
        "Calcular = 1;",
        "Cur.Calcular();",
        "Funcao Calcular(Numero pVal);",
        "{ nX = pVal; }",
    ].join("\n");

    test("a chamada leva à implementação, sem diferenciar maiúsculas", async () => {
        assert.deepStrictEqual(await destinos(fonte, "CALCULAR", 1), [7]);
    });

    test("o Definir Funcao leva à implementação", async () => {
        assert.deepStrictEqual(await destinos(fonte, "Calcular", 1), [7]);
    });

    test("sem implementação no arquivo, leva ao Definir Funcao", async () => {
        assert.deepStrictEqual(await destinos(fonte, "Externa", 2), [1]);
    });

    test("comentário, string, variável e método com o mesmo nome não levam a lugar nenhum", async () => {
        for (const ocorrencia of [2, 3, 4, 5])
            assert.deepStrictEqual(await destinos(fonte, "Calcular", ocorrencia), [], `ocorrência ${ocorrencia}`);
    });
});

suite("Variável, cursor e rótulo: definição e referências (E2)", () => {
    const fonte = [
        "Definir Numero nCod;",
        "Definir Cursor Cur_Cli;",
        'Cur_Cli.SQL "SELECT NOME FROM CLIENTE \\',
        '              WHERE COD = :nCod";',
        "cur_cli.AbrirCursor();",
        "Se (NCOD = 0) VaPara FimRegra;",
        "FimRegra:",
    ].join("\n");

    const abrirFonte = () => vscode.workspace.openTextDocument({ language: "lsp", content: fonte });
    const inicio = (r: vscode.Range) => [r.start.line, r.start.character];

    async function definicao(linha: number, coluna: number) {
        const doc = await abrirFonte();
        const links = await vscode.commands.executeCommand<vscode.LocationLink[]>(
            "vscode.executeDefinitionProvider",
            doc.uri,
            new vscode.Position(linha, coluna)
        );
        return links.map((l) => inicio(l.targetSelectionRange!));
    }

    test("F12 no :bind do SQL, no cursor e no VaPara", async () => {
        assert.deepStrictEqual(await definicao(3, 29), [[0, 15]]);
        assert.deepStrictEqual(await definicao(4, 2), [[1, 15]]);
        assert.deepStrictEqual(await definicao(5, 23), [[6, 0]]);
    });

    test("Shift+F12 lista a declaração, os usos e o SQL", async () => {
        const doc = await abrirFonte();
        const locais = await vscode.commands.executeCommand<vscode.Location[]>(
            "vscode.executeReferenceProvider",
            doc.uri,
            new vscode.Position(0, 16)
        );
        assert.deepStrictEqual(locais.map((l) => inicio(l.range)), [[0, 15], [3, 27], [5, 4]]);
        assert.deepStrictEqual(locais.map((l) => doc.getText(l.range)), ["nCod", "nCod", "NCOD"]);
    });
});

suite("Destaque das ocorrências sob o cursor (E3)", () => {
    const fonte = [
        /* 0 */ "Definir Numero nCod;",
        /* 1 */ "Cur_Cli.SQL \"SELECT NOME FROM CLIENTE WHERE NOME <> ' ' AND COD = :nCod\";",
        /* 2 */ "Se (NCOD = 0) nX = 1; @ nCod @",
        /* 3 */ "Funcao Calcular(Numero nCod); { nX = nCod; }",
        /* 4 */ "Definir Numero nY;",
    ].join("\n");

    /* Linha e texto de cada destaque, com o cursor no meio da n-ésima ocorrência do nome */
    async function destaques(nome: string, ocorrencia = 1) {
        const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: fonte });
        let offset = -1;
        for (let i = 0; i < ocorrencia; i++) offset = fonte.indexOf(nome, offset + 1);
        assert.ok(offset >= 0, `não achei ${nome} no fonte`);
        const achados = await vscode.commands.executeCommand<vscode.DocumentHighlight[]>(
            "vscode.executeDocumentHighlights",
            doc.uri,
            doc.positionAt(offset + 1)
        );
        return achados.map((d) => `${d.range.start.line} ${doc.getText(d.range)}`);
    }

    test("variável: sem diferenciar maiúsculas, com o SQL e sem o comentário e o parâmetro", async () => {
        const esperado = ["0 nCod", "1 nCod", "2 NCOD"];
        assert.deepStrictEqual(await destaques("nCod", 1), esperado);
        assert.deepStrictEqual(await destaques("nCod", 2), esperado); // * a partir do ":nCod"
        assert.deepStrictEqual(await destaques("NCOD"), esperado);
    });

    test("parâmetro: só dentro da função dele", async () => {
        assert.deepStrictEqual(await destaques("nCod", 4), ["3 nCod", "3 nCod"]);
    });

    test("palavra-chave e coluna do SQL continuam com o destaque por texto do VS Code", async () => {
        assert.deepStrictEqual(await destaques("Definir"), ["0 Definir", "4 Definir"]);
        assert.deepStrictEqual(await destaques("NOME"), ["1 NOME", "1 NOME"]);
    });
});

suite("Dobrar código (G5)", () => {
    const fonte = [
        /* 0 */ "@ Regra de exemplo @",
        /* 1 */ "@ sem indentação @",
        /* 2 */ "Definir Alfa aNom;",
        /* 3 */ "Definir Cursor Cur_Cli;",
        /* 4 */ "Se (nX = 1)",
        /* 5 */ "Inicio",
        /* 6 */ 'Cur_Cli.SQL "SELECT NOME \\',
        /* 7 */ 'FROM CLIENTE";',
        /* 8 */ "Cur_Cli.AbrirCursor();",
        /* 9 */ "Fim Senao Inicio",
        /* 10 */ "nY = 2;",
        /* 11 */ "Fim;",
        /* 12 */ "nZ = 3;",
    ].join("\n");

    /* As linhas que continuam na tela, pelo editor de verdade */
    const visiveis = (ed: vscode.TextEditor) =>
        ed.visibleRanges.flatMap((r) =>
            Array.from({ length: r.end.line - r.start.line + 1 }, (_, i) => r.start.line + i)
        );

    test("o VS Code recebe as faixas, e só os comentários como comentário", async () => {
        const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: fonte });
        const faixas = await vscode.commands.executeCommand<vscode.FoldingRange[]>(
            "vscode.executeFoldingRangeProvider",
            doc.uri
        );
        assert.deepStrictEqual(
            faixas.map((f) => [f.start, f.end, f.kind]),
            [
                [0, 1, vscode.FoldingRangeKind.Comment],
                [2, 3, undefined],
                [4, 8, undefined],
                [6, 7, undefined],
                [9, 10, undefined],
            ]
        );
    });

    test("dobrar tudo deixa visíveis os cabeçalhos, o Senao e o Fim", async () => {
        const ed = await abrir(fonte);
        await esperar(500); // * As faixas são pedidas com atraso
        await vscode.commands.executeCommand("editor.foldAll");
        await esperar(300);
        assert.deepStrictEqual(visiveis(ed), [0, 2, 4, 9, 11, 12]);

        await vscode.commands.executeCommand("editor.unfoldAll");
        await esperar(300);
        assert.strictEqual(visiveis(ed).length, 13);
    });

    test("dobrar só os comentários", async () => {
        const ed = await abrir(fonte);
        await esperar(500);
        await vscode.commands.executeCommand("editor.foldAllBlockComments");
        await esperar(300);
        assert.deepStrictEqual(visiveis(ed), [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    });
});
