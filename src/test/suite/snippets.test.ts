import * as assert from "assert";
import * as vscode from "vscode";
import { LINGUAGENS } from "../../arquivos";

const { commands, window, workspace } = vscode;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* Abre o fonte com o cursor no "|" */
async function abrir(fonte: string, linguagem = "lsp", opcoes: vscode.TextEditorOptions = {}) {
    const offset = fonte.indexOf("|");
    assert.ok(offset >= 0);
    const doc = await workspace.openTextDocument({ language: linguagem, content: fonte.replace("|", "") });
    const editor = await window.showTextDocument(doc);
    editor.options = { tabSize: 4, insertSpaces: false, ...opcoes };
    const pos = doc.positionAt(offset);
    editor.selection = new vscode.Selection(pos, pos);
    await esperar(100);
    return { doc, editor, pos };
}

async function listar(doc: vscode.TextDocument, pos: vscode.Position) {
    const lista = await commands.executeCommand<vscode.CompletionList>("vscode.executeCompletionItemProvider", doc.uri, pos);
    return lista.items.filter((item) => item.kind === vscode.CompletionItemKind.Snippet);
}

/* Insere como o VS Code faz ao aceitar a sugestão. A lista aberta na tela depende do foco da janela. */
async function inserir(rotulo: string, fonte: string, linguagem?: string, opcoes?: vscode.TextEditorOptions, eol?: vscode.EndOfLine) {
    const { doc, editor, pos } = await abrir(fonte, linguagem, opcoes);
    if (eol) await editor.edit((e) => e.setEndOfLine(eol));
    const item = (await listar(doc, pos)).find((i) => i.label === rotulo);
    assert.ok(item, `${rotulo} em ${JSON.stringify(fonte)}`);
    assert.strictEqual(item.keepWhitespace, true);
    const inserido = await editor.insertSnippet(item.insertText as vscode.SnippetString, pos, {
        undoStopBefore: true,
        undoStopAfter: true,
        keepWhitespace: true,
    } as Parameters<vscode.TextEditor["insertSnippet"]>[2]);
    assert.ok(inserido);
    return { doc, editor };
}

const digitar = async (texto: string) => {
    await commands.executeCommand("type", { text: texto });
    await esperar(60);
};
const proximo = async () => {
    await commands.executeCommand("hideSuggestWidget");
    await commands.executeCommand("jumpToNextSnippetPlaceholder");
    await esperar(60);
};
/* As linhas, sem o espaço que alinha a "\" */
const linhas = (doc: vscode.TextDocument) =>
    doc
        .getText()
        .split(/\r?\n/)
        .map((linha) => linha.replace(/ +\\$/, " \\"));

async function formatado(doc: vscode.TextDocument, formatador: string) {
    const lsp = workspace.getConfiguration("lsp");
    await lsp.update("formatador", formatador, vscode.ConfigurationTarget.Global);
    try {
        const edicoes = await commands.executeCommand<vscode.TextEdit[]>("vscode.executeFormatDocumentProvider", doc.uri, {
            tabSize: 4,
            insertSpaces: false,
        });
        return edicoes ?? [];
    } finally {
        await lsp.update("formatador", undefined, vscode.ConfigurationTarget.Global);
    }
}

suite("Snippets (I3)", () => {
    test("nas duas linguagens, e só onde começa um comando", async () => {
        for (const linguagem of LINGUAGENS) {
            const { doc, pos } = await abrir("nX = 1;\n|", linguagem);
            const snippets = await listar(doc, pos);
            assert.strictEqual(snippets.length, 7, linguagem);
            for (const fonte of ["Cur_X.|", "@ c| @", 'aX = "c|";', "nX = c|", "Definir |"]) {
                const { doc, pos } = await abrir(fonte, linguagem);
                assert.deepStrictEqual(await listar(doc, pos), [], fonte);
            }
        }
    });

    test("cursor num bloco: preenchido na ordem, com o nome repetido, e os formatadores não mudam nada", async () => {
        const { doc } = await inserir("Cursor com Achou", "Se(nX = 1)\n{\n\t|\n}", "lsp", {}, vscode.EndOfLine.CRLF);
        for (const formatador of ["atual", "novo"]) assert.deepStrictEqual(await formatado(doc, formatador), [], formatador);
        await digitar("E140NFV");
        await proximo();
        await proximo(); // * A tabela é a do nome do cursor
        await digitar("NumNfv");
        await proximo();
        await digitar("CodFil = :nCodFil");
        await proximo();
        await proximo();
        await proximo();
        await digitar(" @ fim @");
        assert.ok(!/[^\r]\n/.test(doc.getText()));
        assert.deepStrictEqual(linhas(doc), [
            "Se(nX = 1)",
            "{",
            "\tDefinir Cursor Cur_E140NFV;",
            '\tCur_E140NFV.SQL "SELECT \\',
            "                         NumNfv \\",
            "                     FROM \\",
            "                         E140NFV \\",
            "                     WHERE \\",
            '                         CodFil = :nCodFil";',
            "\tCur_E140NFV.AbrirCursor();",
            "\tSe(Cur_E140NFV.Achou)",
            "\t{",
            "\t\tnNumNfv = Cur_E140NFV.NumNfv; @ fim @",
            "\t}",
            "\tCur_E140NFV.FecharCursor();",
            "}",
        ]);
    });

    test("função, com espaços: o corpo é o último a preencher", async () => {
        const { doc } = await inserir("Funcao com Definir e contrato", "|", "lsp-pacote", { insertSpaces: true, tabSize: 2 });
        await digitar("SomarPedidos");
        await proximo();
        await proximo();
        await digitar("nVlrPed");
        await proximo();
        await digitar("nVlrPed = 1;");
        assert.deepStrictEqual(linhas(doc), [
            "Definir Funcao SomarPedidos();",
            "",
            "@ entrada: nCodEmp @",
            "@ retorno: nVlrPed @",
            "Funcao SomarPedidos();",
            "Inicio",
            "  nVlrPed = 1;",
            "Fim;",
        ]);
    });

    suite("digitando", () => {
        const palavras_do_vscode = (valor: string | undefined) =>
            workspace.getConfiguration("editor").update("wordBasedSuggestions", valor, vscode.ConfigurationTarget.Global);
        // * Sem as palavras dos documentos que os outros testes deixaram abertos
        setup(() => palavras_do_vscode("off"));
        teardown(() => palavras_do_vscode(undefined));

        /* Digita com a lista aberta desde a primeira letra e aceita o que estiver em destaque, como o Enter e o Tab */
        async function digitar_e_aceitar(palavra: string, fonte = "|") {
            const { doc } = await abrir(fonte);
            await digitar(palavra[0]);
            await commands.executeCommand("editor.action.triggerSuggest");
            await esperar(300);
            for (const letra of palavra.slice(1)) await digitar(letra);
            await esperar(600);
            await commands.executeCommand("acceptSelectedSuggestion");
            await esperar(100);
            return linhas(doc);
        }

        test("a palavra reservada e a nativa vêm antes do snippet", async () => {
            const CASOS = { se: "se", definir: "definir", funcao: "funcao", func: "Funcao", mens: "Mensagem" };
            for (const [digitado, esperado] of Object.entries(CASOS))
                assert.deepStrictEqual(await digitar_e_aceitar(digitado), [esperado], digitado);
            assert.deepStrictEqual(await digitar_e_aceitar("cur", "Definir Cursor Cur_X;\n|"), ["Definir Cursor Cur_X;", "Cur_X"]);
        });

        test("cursor e transacao trazem o snippet, com o SQL alinhado com espaços", async () => {
            const cursor = await digitar_e_aceitar("cursor", "Se(nX = 1)\n{\n\t|\n}");
            assert.strictEqual(cursor[2], "\tDefinir Cursor Cur_E000TAB;");
            assert.strictEqual(cursor[4], " ".repeat(25) + "CodEmp \\");
            assert.strictEqual((await digitar_e_aceitar("transac"))[0], "IniciarTransacao();");
        });
    });
});
