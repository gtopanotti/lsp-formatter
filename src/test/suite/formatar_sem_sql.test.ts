import * as assert from "assert";
import * as vscode from "vscode";

const { commands, window, workspace } = vscode;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* Sem valor, volta ao padrão */
const configurar = (nome: string, valor?: unknown) =>
    workspace.getConfiguration("lsp").update(nome, valor, vscode.ConfigurationTarget.Global);

suite("lsp.formatarSql (F4)", () => {
    teardown(async () => {
        await configurar("formatador");
        await configurar("formatarSql");
    });

    const SQL = '"select A \\\n\tfrom T   \\\nwhere B = :nX"';
    const FONTE = `nA=1;\nFuncao Um();\n{\nCur_X.SQL  ${SQL};\nnB=2;\n}\nnC=3;`;
    const FUNCAO = `Funcao Um();\n{\n\tCur_X.SQL ${SQL};\n\tnB = 2;\n}`;

    async function depois_de(comando: string): Promise<string> {
        const document = await workspace.openTextDocument({ language: "lsp", content: FONTE });
        const editor = await window.showTextDocument(document, { preview: false });
        editor.options = { insertSpaces: false, tabSize: 4 };
        editor.selection = new vscode.Selection(4, 0, 4, 5); // * no meio do SQL
        await esperar(200);
        await commands.executeCommand(comando);
        await esperar(200);
        return document.getText();
    }

    for (const formatador of ["atual", "novo"])
        test(`desligada, o documento, a seleção e a função não mexem no SQL (${formatador})`, async () => {
            await configurar("formatador", formatador);
            await configurar("formatarSql", false);
            assert.strictEqual(await depois_de("editor.action.formatDocument"), `nA = 1;\n${FUNCAO}\nnC = 3;`);
            assert.strictEqual(await depois_de("editor.action.formatSelection"), FONTE.replace("SQL  ", "SQL "));
            assert.strictEqual(await depois_de("lsp.formatarFuncao"), `nA=1;\n${FUNCAO}\nnC=3;`);
        });

    test("vem ligada, e ligar de novo vale na hora", async () => {
        assert.strictEqual(workspace.getConfiguration("lsp").get("formatarSql"), true);
        const ligada = await depois_de("editor.action.formatDocument");
        assert.match(ligada, /\tCur_X\.SQL "SELECT +\\\n/);
        await configurar("formatarSql", false);
        assert.ok((await depois_de("editor.action.formatDocument")).includes(SQL));
        await configurar("formatarSql", true);
        assert.strictEqual(await depois_de("editor.action.formatDocument"), ligada);
    });
});
