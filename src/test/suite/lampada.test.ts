import * as assert from "assert";
import * as vscode from "vscode";
import { ate } from "../apoio";

const { commands, workspace, languages } = vscode;

suite("Lâmpada nos erros e avisos (D3)", () => {
    async function abrir(content: string, language = "lsp"): Promise<vscode.TextDocument> {
        const documento = await workspace.openTextDocument({ language, content });
        await ate(() => languages.getDiagnostics(documento.uri).length > 0, "sublinhar o problema");
        return documento;
    }

    /* O que a lâmpada oferece ali, sem o "Fix" do Copilot, que o VS Code põe junto */
    async function pedir(documento: vscode.TextDocument, faixa: vscode.Range): Promise<vscode.CodeAction[]> {
        const todas = await commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", documento.uri, faixa);
        return todas.filter(({ kind }) => kind?.value === vscode.CodeActionKind.QuickFix.value);
    }
    const no_primeiro = (documento: vscode.TextDocument) => pedir(documento, languages.getDiagnostics(documento.uri)[0].range);

    test("corrige o erro de sintaxe, nas duas linguagens e com a quebra de linha do documento", async () => {
        for (const linguagem of ["lsp", "lsp-pacote"]) {
            const documento = await abrir('aX = "SELECT A\r\n FROM T \\\r\n WHERE A = 1";', linguagem);
            const [acao, ...outras] = await no_primeiro(documento);
            assert.deepStrictEqual(outras, []);
            assert.deepStrictEqual([acao.title, acao.isPreferred], ['Acrescentar "\\" no fim da linha', true]);
            assert.ok(await workspace.applyEdit(acao.edit!));
            assert.strictEqual(documento.getText(), 'aX = "SELECT A \\\r\n FROM T \\\r\n WHERE A = 1";');
            await ate(() => !languages.getDiagnostics(documento.uri).length, "o sublinhado sair");
        }
    });

    test("no aviso, também abre a configuração da regra", async () => {
        const documento = await abrir("nX = 1;\r\nCur_X.AbrirCursor();");
        const [definir, configurar, ...outras] = await no_primeiro(documento);
        assert.deepStrictEqual(outras, []);
        assert.strictEqual(definir.title, 'Acrescentar "Definir Cursor Cur_X;"');
        assert.strictEqual(configurar.title, 'Configurar o aviso "definirFaltando"');
        assert.deepStrictEqual(configurar.command?.arguments, ["lsp.avisos.definirFaltando"]);
        assert.ok(await workspace.applyEdit(definir.edit!));
        assert.strictEqual(documento.getText(), "Definir Cursor Cur_X;\r\nnX = 1;\r\nCur_X.AbrirCursor();");
    });

    test("não oferece nada fora do que está sublinhado, nem para o que já foi corrigido", async () => {
        const documento = await abrir("nY = 1;\nnX = 1");
        const na_linha = (linha: number) => pedir(documento, new vscode.Range(linha, 0, linha, 7));
        assert.deepStrictEqual(await na_linha(0), []);
        assert.strictEqual((await na_linha(1)).length, 1);
        const edicao = new vscode.WorkspaceEdit();
        edicao.insert(documento.uri, new vscode.Position(1, 6), ";");
        assert.ok(await workspace.applyEdit(edicao));
        assert.strictEqual(languages.getDiagnostics(documento.uri).length, 1); // * Ainda não conferiu de novo
        assert.deepStrictEqual(await na_linha(1), []);
    });
});
