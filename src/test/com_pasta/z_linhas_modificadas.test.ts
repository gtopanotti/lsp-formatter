import * as assert from "assert";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

const { commands, workspace } = vscode;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* As linhas que mudaram desde o commit quem diz é a extensão do Git, que vem com o VS Code. Ela prende a pasta até a
 * janela fechar, e os outros testes precisam da pasta limpa: por isso o "z_", para este ser o último, e quem apaga a
 * pasta é o runTest.ts. */
suite("Formatar linhas modificadas (F5)", () => {
    const pasta = path.join(workspace.workspaceFolders![0].uri.fsPath, "modificadas");
    const arquivo = path.join(pasta, "regra.lsp");
    const git = (...argumentos: string[]) =>
        execFileSync("git", ["-c", "user.name=teste", "-c", "user.email=teste@exemplo.com", ...argumentos], { cwd: pasta });

    suiteSetup(async () => {
        fs.mkdirSync(pasta);
        fs.writeFileSync(arquivo, "nA=1;\nSe (nX=1)\n{\n  nB=2;\n  nC=3;\n}\nnD=4;\n");
        git("init", "--quiet");
        git("add", ".");
        git("commit", "--quiet", "--no-gpg-sign", "-m", "inicial");
        const extensao = await vscode.extensions.getExtension("vscode.git")!.activate();
        await extensao.getAPI(1).openRepository(vscode.Uri.file(pasta));
    });
    test("só elas, na indentação dos vizinhos", async () => {
        const ed = await vscode.window.showTextDocument(vscode.Uri.file(arquivo), { preview: false });
        await ed.edit((e) => {
            e.replace(new vscode.Range(3, 0, 3, 7), "nB=20;");
            e.replace(new vscode.Range(6, 0, 6, 5), "nD=40;");
        });
        const esperado = "nA=1;\nSe (nX=1)\n{\n  nB = 20;\n  nC=3;\n}\nnD = 40;\n";
        // * A comparação com o commit leva um tempo para ficar pronta
        for (let i = 0; i < 50 && ed.document.getText() !== esperado; i++) {
            await commands.executeCommand("editor.action.formatChanges");
            await esperar(100);
        }
        assert.strictEqual(ed.document.getText(), esperado);
        await commands.executeCommand("workbench.action.files.revert");
    });
});
