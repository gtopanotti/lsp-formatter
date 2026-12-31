import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { apagar, ate, esperar } from "../apoio";

const abrirTexto = (content: string, language = "lsp") => vscode.workspace.openTextDocument({ language, content });

/* "linha:coluna-coluna mensagem" de cada aviso */
const avisos = (doc: vscode.TextDocument) =>
    vscode.languages.getDiagnostics(doc.uri).map((d) => {
        const { start, end } = d.range;
        return `${start.line}:${start.character}-${end.character} ${d.message}`;
    });

async function trocar(doc: vscode.TextDocument, texto: string) {
    const we = new vscode.WorkspaceEdit();
    we.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), texto);
    await vscode.workspace.applyEdit(we);
}

suite("Erro de sintaxe enquanto digita (D1)", () => {
    const FALTA_PV = '0:5-6 Esperando ";"';

    /* Este arquivo de teste é o primeiro a rodar, e é a abertura do documento que ativa a extensão */
    test("confere o documento que já estava aberto quando a extensão ativou", async () => {
        const doc = await abrirTexto("nX = 1");
        await ate(() => avisos(doc).length > 0, "sem aviso no documento que já estava aberto");
        assert.deepStrictEqual(avisos(doc), [FALTA_PV]);
    });

    test("ao abrir, sublinha todos os erros sem esperar", async () => {
        const doc = await abrirTexto("nA = \nnB = 2\nnC = 3;\nFuncao X();\nInicio\n");
        await esperar(100); // * Menos que o atraso da digitação
        assert.deepStrictEqual(avisos(doc), [
            "0:3-4 Esperando uma expressão",
            '1:5-6 Esperando ";"',
            '4:0-6 "Inicio" sem fechar',
        ]);
        const [d] = vscode.languages.getDiagnostics(doc.uri);
        assert.deepStrictEqual([d.severity, d.source, d.code], [vscode.DiagnosticSeverity.Warning, "LSP", "sintaxe"]);
    });

    test("ao digitar, espera a pausa e só confere o último texto", async () => {
        const doc = await abrirTexto("nX = 1;");
        const conferidos: string[][] = [];
        const ouvinte = vscode.languages.onDidChangeDiagnostics((e) => {
            if (!e.uris.some((u) => u.toString() === doc.uri.toString())) return;
            // * O VS Code devolve à extensão cada mudança; se a resposta demora, o evento vem repetido
            const agora = avisos(doc);
            if (String(agora) !== String(conferidos[conferidos.length - 1])) conferidos.push(agora);
        });
        for (const texto of ["nX = ;", "nX = (;", "nX = 1"]) {
            await trocar(doc, texto);
            await esperar(150);
            assert.deepStrictEqual(avisos(doc), [], texto);
        }
        await ate(() => avisos(doc).length > 0, "o aviso não apareceu");
        assert.deepStrictEqual(avisos(doc), [FALTA_PV]);

        await trocar(doc, "nX = 1;");
        await ate(() => !avisos(doc).length, "o aviso não saiu depois de corrigir");
        await esperar(200); // * O evento chega depois da troca
        ouvinte.dispose();
        assert.deepStrictEqual(conferidos, [[FALTA_PV], []]);
    });

    test("limpa quando deixa de ser LSP, e volta quando é LSP de novo", async () => {
        const doc = await abrirTexto("nX = 1");
        await ate(() => avisos(doc).length === 1, "sem aviso ao abrir");
        await trocar(doc, "nX = 12"); // * Com uma conferência pendente
        const texto = await vscode.languages.setTextDocumentLanguage(doc, "plaintext");
        await esperar(800);
        assert.deepStrictEqual(avisos(texto), []);
        const lsp = await vscode.languages.setTextDocumentLanguage(texto, "lsp");
        await ate(() => avisos(lsp).length === 1, "sem aviso ao voltar para LSP");
    });

    test("limpa ao fechar o documento, mesmo com uma conferência pendente", async () => {
        const doc = await abrirTexto("nX = 1");
        await vscode.window.showTextDocument(doc);
        await ate(() => avisos(doc).length === 1, "sem aviso ao abrir");
        await trocar(doc, "nX = 12");
        await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        await ate(() => doc.isClosed, "o documento não fechou");
        await esperar(800);
        assert.deepStrictEqual(avisos(doc), []);
    });

    test("outra linguagem não é conferida", async () => {
        const doc = await abrirTexto("nX = 1", "plaintext");
        await trocar(doc, "nX = (");
        await esperar(800);
        assert.deepStrictEqual(avisos(doc), []);
    });
});

suite("Avisos das regras da linguagem (D2)", () => {
    const LINHA_LONGA = "nX = 1;".padEnd(260) + "nX = 2;";
    const FONTE = `Definir Cursor Cur_X;\nCur_X.AbrirCursor();\nnTotal = nQtdPed;\n${LINHA_LONGA}`;
    const codigos = (doc: vscode.TextDocument) => vscode.languages.getDiagnostics(doc.uri).map((d) => d.code);

    const configurar = (regra: string, ligada: boolean | undefined) =>
        vscode.workspace.getConfiguration("lsp.avisos").update(regra, ligada, vscode.ConfigurationTarget.Global);

    test("cada aviso com o código da regra; o que não é erro aparece como informação", async () => {
        const doc = await abrirTexto(FONTE);
        await ate(() => codigos(doc).length > 0, "sem aviso ao abrir");
        const { Information, Warning } = vscode.DiagnosticSeverity;
        assert.deepStrictEqual(
            vscode.languages.getDiagnostics(doc.uri).map((d) => [d.code, d.severity, d.source, d.range.start.line]),
            [
                ["cursorSemFechar", Warning, "LSP", 1],
                ["linhaLonga", Information, "LSP", 3],
            ]
        );
    });

    test("ligar e desligar uma regra vale na hora, nos documentos já abertos", async () => {
        const doc = await abrirTexto(FONTE);
        const outro = await abrirTexto(FONTE);
        const agora = (...esperados: string[]) =>
            ate(
                () => [doc, outro].every((d) => String(codigos(d)) === String(esperados)),
                `esperava ${esperados}, veio ${codigos(doc)} e ${codigos(outro)}`
            );
        try {
            await agora("cursorSemFechar", "linhaLonga");
            await configurar("cursorSemFechar", false);
            await agora("linhaLonga");
            await configurar("variavelSemValor", true);
            await agora("variavelSemValor", "linhaLonga");
        } finally {
            await configurar("cursorSemFechar", undefined);
            await configurar("variavelSemValor", undefined);
        }
        await agora("cursorSemFechar", "linhaLonga");
    });

    test("formatar um código só com avisos continua funcionando", async () => {
        const doc = await abrirTexto("Definir Cursor Cur_X;\nCur_X.AbrirCursor( );\nnX=1;");
        await ate(() => codigos(doc).length === 1, "sem aviso ao abrir");
        const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
            "vscode.executeFormatDocumentProvider",
            doc.uri,
            { tabSize: 4, insertSpaces: false }
        );
        assert.ok(edits.length > 0);
    });
});

suite("Formatar com erro (D1)", () => {
    /* Só o formatador "atual" recusa: ele lê ">-" como um operador só. Quando ele sair (A2), trocar o exemplo. */
    const SO_O_FORMATADOR_RECUSA = "Se (nX>-1) nY=1;";
    /* Sem valor, volta ao padrão */
    const usar_formatador = (valor?: "atual") =>
        vscode.workspace.getConfiguration("lsp").update("formatador", valor, vscode.ConfigurationTarget.Global);

    const { window } = vscode;
    const originais = { showErrorMessage: window.showErrorMessage, setStatusBarMessage: window.setStatusBarMessage };
    let caixas: string[] = [];
    let barra: string[] = [];

    setup(() => {
        caixas = [];
        barra = [];
        Object.assign(window, {
            showErrorMessage: async (m: string) => void caixas.push(m),
            setStatusBarMessage: (m: string) => {
                barra.push(m);
                return { dispose: () => undefined };
            },
        });
    });
    teardown(async () => {
        Object.assign(window, originais);
        await usar_formatador();
    });

    async function formatar(doc: vscode.TextDocument) {
        const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
            "vscode.executeFormatDocumentProvider",
            doc.uri,
            { tabSize: 4, insertSpaces: false }
        );
        return (edits || []).length;
    }

    test("erro sublinhado: sem caixa de mensagem, com o motivo na barra de status", async () => {
        const doc = await abrirTexto("nX=1;\nnY=(2;");
        assert.strictEqual(await formatar(doc), 0);
        assert.deepStrictEqual(caixas, []);
        assert.strictEqual(barra.length, 1);
        assert.ok(barra[0].includes('Esperando ")" (linha 2)') && barra[0].includes(path.basename(doc.fileName)), barra[0]);
        assert.deepStrictEqual(avisos(doc), ['1:4-5 Esperando ")"']);
    });

    test("logo depois de digitar, sublinha sem esperar a pausa", async () => {
        const doc = await abrirTexto("nX=1;");
        await trocar(doc, "nX=;");
        await formatar(doc);
        assert.deepStrictEqual(avisos(doc), ["0:2-3 Esperando uma expressão"]);
        assert.deepStrictEqual(caixas, []);
    });

    test("sem nada sublinhado, a caixa de mensagem continua e diz de que arquivo é", async () => {
        await usar_formatador("atual");
        const doc = await abrirTexto(SO_O_FORMATADOR_RECUSA);
        assert.strictEqual(await formatar(doc), 0);
        assert.deepStrictEqual(avisos(doc), []);
        assert.strictEqual(caixas.length, 1);
        assert.ok(caixas[0].startsWith(`${path.basename(doc.fileName)} não foi formatado`), caixas[0]);
        assert.deepStrictEqual(barra, []);
    });

    test("o cursor só vai até o erro se ele estiver fora da tela", async () => {
        const doc = await abrirTexto("nX=;\n" + "nY=1;\n".repeat(300));
        const editor = await vscode.window.showTextDocument(doc);
        const cursor = async (linha: number, erro_na_tela: boolean) => {
            editor.selection = new vscode.Selection(linha, 2, linha, 2);
            editor.revealRange(editor.selection, vscode.TextEditorRevealType.AtTop);
            const na_tela = (l: number) => editor.visibleRanges.some((r) => r.start.line <= l && l <= r.end.line);
            await ate(() => na_tela(linha) && na_tela(0) === erro_na_tela, `mostrar a linha ${linha}`);
        };
        await cursor(3, true);
        await formatar(doc);
        assert.deepStrictEqual([editor.selection.active.line, editor.selection.active.character], [3, 2]);

        await cursor(250, false);
        await formatar(doc);
        assert.strictEqual(editor.selection.active.line, 0);
    });

    test("Salvar todos com formatar ao salvar: salva tudo e diz qual não formatou", async () => {
        const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "lsp-formatter-"));
        const config = vscode.workspace.getConfiguration("editor", { languageId: "lsp" });
        await config.update("formatOnSave", true, vscode.ConfigurationTarget.Global, true);
        await usar_formatador("atual");
        try {
            const textos = { certo: "nX=1;", erro: "nX=(1;", recusado: SO_O_FORMATADOR_RECUSA };
            const arquivo = (nome: string) => path.join(pasta, nome + ".lsp");
            for (const [nome, texto] of Object.entries(textos)) {
                fs.writeFileSync(arquivo(nome), "");
                const doc = await vscode.workspace.openTextDocument(arquivo(nome));
                await vscode.window.showTextDocument(doc, { preview: false });
                await trocar(doc, texto);
            }
            // * O comando "Salvar todos" abriria a janela de salvar para os documentos sem arquivo dos outros testes
            await vscode.workspace.saveAll(false);

            const salvos = Object.keys(textos).map((nome) => fs.readFileSync(arquivo(nome), "utf8"));
            assert.deepStrictEqual(salvos, ["nX = 1;", textos.erro, textos.recusado]);
            assert.deepStrictEqual(caixas.map((c) => c.split(" ")[0]), ["recusado.lsp"]);
            assert.deepStrictEqual(barra.map((b) => b.split(" ")[1]), ["erro.lsp"]);
        } finally {
            await config.update("formatOnSave", undefined, vscode.ConfigurationTarget.Global, true);
            await vscode.commands.executeCommand("workbench.action.closeAllEditors");
            await apagar(pasta);
        }
    });
});
