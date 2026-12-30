import * as assert from "assert";
import * as vscode from "vscode";

/* Nesta janela não há pasta aberta; com pasta, ver com_pasta/procurar_funcao.test.ts */
suite("Procurar função sem pasta aberta (E5)", () => {
    const procurar = async (digitado: string) =>
        (
            await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
                "vscode.executeWorkspaceSymbolProvider",
                digitado
            )
        ).map(({ name, kind, containerName, location }) => ({
            nome: name,
            tipo: kind,
            conteiner: containerName,
            onde: location.uri.toString(),
            linha: location.range.start.line,
        }));

    test("procura nos documentos abertos, mesmo sem arquivo", async () => {
        const documento = await vscode.workspace.openTextDocument({
            language: "lsp",
            content: "nX = 1;\nFuncao CalcularFreteTeste(); { }",
        });
        await vscode.workspace.openTextDocument({
            language: "plaintext",
            content: "Funcao CalcularFreteTeste(); { }",
        });
        const esperada = {
            nome: "CalcularFreteTeste",
            tipo: vscode.SymbolKind.Function,
            conteiner: "",
            onde: documento.uri.toString(),
            linha: 1,
        };
        assert.deepStrictEqual(await procurar("CALCfrete"), [esperada]);
        assert.deepStrictEqual(await procurar("fretecalc"), []);
    });

    test("a versão antiga que o Git mostra na comparação não entra", async () => {
        const registro = vscode.workspace.registerTextDocumentContentProvider("versao-antiga", {
            provideTextDocumentContent: () => "Funcao SoNaVersaoAntiga(); { }",
        });
        const antiga = await vscode.workspace.openTextDocument(vscode.Uri.parse("versao-antiga:/regra.lsp"));
        assert.strictEqual(antiga.languageId, "lsp");
        assert.deepStrictEqual(await procurar("SoNaVersaoAntiga"), []);
        registro.dispose();
    });
});
