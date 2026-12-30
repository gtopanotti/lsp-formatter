import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

const { ConfigurationTarget, window, workspace } = vscode;

/* Roda na janela com a pasta temporária aberta (ver runTest.ts), para a configuração ser a da pasta */
suite("lsp.formatarSql na configuração da pasta, ao salvar (F4)", () => {
    const pasta = workspace.workspaceFolders![0].uri;
    const regras = path.join(pasta.fsPath, "sql_intacto");
    const ao_salvar = (valor?: boolean) =>
        workspace
            .getConfiguration("editor", { languageId: "lsp" })
            .update("formatOnSave", valor, ConfigurationTarget.Global, true);
    const na_pasta = (nome: string, valor?: unknown) =>
        workspace.getConfiguration("lsp", pasta).update(nome, valor, ConfigurationTarget.WorkspaceFolder);

    suiteSetup(async () => {
        fs.mkdirSync(regras);
        await ao_salvar(true);
        await na_pasta("formatarSql", false);
    });
    suiteTeardown(async () => {
        await ao_salvar();
        await na_pasta("formatador");
        await na_pasta("formatarSql");
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        for (const nome of [regras, path.join(pasta.fsPath, ".vscode")])
            fs.rmSync(nome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });

    const SQL = '"select A \\\n\tfrom T   \\\nwhere B = :nX"';

    for (const formatador of ["atual", "novo"])
        test(`formata o código e não o SQL (${formatador})`, async () => {
            await na_pasta("formatador", formatador);
            // * Um arquivo por teste: o VS Code não salva o que outro programa regravou no disco
            const arquivo = path.join(regras, `${formatador}.lsp`);
            fs.writeFileSync(arquivo, "nA = 0;\n");
            const { document } = await window.showTextDocument(vscode.Uri.file(arquivo), { preview: false });
            const edicao = new vscode.WorkspaceEdit();
            edicao.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), `nA=1;\nCur_X.SQL  ${SQL};\n`);
            assert.ok(await workspace.applyEdit(edicao));
            assert.ok(await document.save());
            assert.strictEqual(fs.readFileSync(arquivo, "utf8"), `nA = 1;\nCur_X.SQL ${SQL};`);
        });

    test("documento de fora da pasta continua com o padrão", async () => {
        const document = await workspace.openTextDocument({ language: "lsp", content: `Cur_X.SQL ${SQL};` });
        const edicoes = await vscode.commands.executeCommand<vscode.TextEdit[]>(
            "vscode.executeFormatDocumentProvider",
            document.uri,
            { tabSize: 4, insertSpaces: false }
        );
        assert.ok(edicoes.length, "o SQL teria de ser reescrito");
    });
});
