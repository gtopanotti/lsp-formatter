import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

const { ConfigurationTarget, commands, workspace } = vscode;

suite("Ficha do identificador de regra (I4)", () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "lsp-ficha-"));
    const mostrar = (valor?: boolean) =>
        workspace.getConfiguration("lsp").update("fichaDoIdentificador", valor, ConfigurationTarget.Global);

    suiteTeardown(async () => {
        await mostrar();
        await commands.executeCommand("workbench.action.closeAllEditors");
        fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });

    async function fichas(nome: string, texto = "@ Regra @\nnX = 1;\n") {
        const arquivo = path.join(pasta, nome);
        fs.mkdirSync(path.dirname(arquivo), { recursive: true });
        fs.writeFileSync(arquivo, texto);
        const { uri } = await workspace.openTextDocument(arquivo);
        return pedir(uri);
    }
    const pedir = (uri: vscode.Uri) =>
        commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider", uri, 10);

    test("fica na primeira linha e abre a página da ficha", async () => {
        const [ficha, ...outras] = await fichas("15 - VEN-135LEIBA01 - Exemplo com acentuação.lsp");
        assert.deepStrictEqual(outras, []);
        assert.ok(ficha.range.isEqual(new vscode.Range(0, 0, 0, 0)));
        // * O VS Code não devolve a dica por este comando
        const { title, command, arguments: argumentos } = ficha.command!;
        assert.strictEqual(title, "VEN-135LEIBA01 · Vendas · telas F135FEC, F135FET\u00a0$(link-external)");
        // * O VS Code troca o "vscode.open" pelo comando interno dele
        assert.match(command, /\.open$/);
        assert.strictEqual(
            vscode.Uri.from(argumentos![0]).toString(),
            "https://documentacao.senior.com.br/gestaoempresarialerp/5.10.4/identificadores_regras/ven_135leiba01.htm"
        );
    });

    test("uma para cada identificador do nome, também em arquivo vazio e em .lspt", async () => {
        const achadas = await fichas("15-VEN-140CNFEC01-140CNFEC02.lspt", "");
        assert.deepStrictEqual(
            achadas.map((f) => f.command!.title.split(" ")[0]).sort(),
            ["VEN-140CNFEC01", "VEN-140CNFEC02"]
        );
    });

    test("identificador sem o endereço da ficha: só o texto", async () => {
        const [ficha] = await fichas("VEN-140GECAN02.lsp");
        assert.strictEqual(ficha.command!.title.split(" · ")[1], "Vendas");
        assert.ok(!ficha.command!.title.includes("$("));
        assert.strictEqual(ficha.command!.command, "");
    });

    test("nada em nome sem identificador, em código que não existe nem em outra linguagem", async () => {
        assert.deepStrictEqual(await fichas("15-Regra de Exemplo.lsp"), []);
        assert.deepStrictEqual(await fichas("15-VEN-135LEIB01.lsp"), []);
        assert.deepStrictEqual(await fichas("VEN-135LEIBA01.txt"), []);
        assert.deepStrictEqual(await fichas(path.join("VEN-135LEIBA01.LSP", "Rule.txt")), [], "o nome da pasta não conta");
    });

    test("a configuração desliga e liga sem recarregar a janela", async () => {
        const { uri } = await workspace.openTextDocument(path.join(pasta, "VEN-140GECAN02.lsp"));
        await mostrar(false);
        assert.deepStrictEqual(await pedir(uri), []);
        await mostrar(true);
        assert.strictEqual((await pedir(uri)).length, 1);
    });
});
