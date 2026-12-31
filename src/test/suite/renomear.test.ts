import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { apagar } from "../apoio";

suite("Renomear (E4)", () => {
    const FONTE = [
        /* 0 */ "Definir Numero nCod;",
        /* 1 */ 'ExecSql "DELETE T WHERE C = :NCOD  \\',
        /* 2 */ '             AND D = 1"; @ nCod @',
        /* 3 */ "nCod = DatSis;",
        /* 4 */ "Definir Numero nOutra;",
    ].join("\n");
    const no_ncod = new vscode.Position(3, 2);
    let doc: vscode.TextDocument;

    suiteSetup(async () => {
        doc = await vscode.workspace.openTextDocument({ language: "lsp", content: FONTE });
    });

    const preparar = async (pos: vscode.Position) =>
        vscode.commands.executeCommand<{ range: vscode.Range; placeholder: string }>("vscode.prepareRename", doc.uri, pos);
    const renomear = async (uri: vscode.Uri, pos: vscode.Position, novo: string) =>
        vscode.commands.executeCommand<vscode.WorkspaceEdit>("vscode.executeDocumentRenameProvider", uri, pos, novo);

    test("a caixa abre com o nome inteiro ou diz por que não pode", async () => {
        const { range, placeholder } = await preparar(no_ncod);
        assert.strictEqual(placeholder, "nCod");
        assert.ok(range.isEqual(new vscode.Range(3, 0, 3, 4)), JSON.stringify(range));
        await assert.rejects(preparar(new vscode.Position(3, 9)), /não tem "Definir" neste arquivo/);
        await assert.rejects(preparar(new vscode.Position(2, 28)), /Ponha o cursor/);
    });

    test("nome que se misturaria com outro é recusado, com o motivo", async () => {
        await assert.rejects(renomear(doc.uri, no_ncod, "nOutra"), /"nOutra" já é usado neste arquivo \(linha 5\)/);
        assert.strictEqual(doc.getText(), FONTE);
    });

    test("função em documento ainda não salvo", async () => {
        const novo = await vscode.workspace.openTextDocument({ language: "lsp", content: "Funcao Um(); { }\nUm();" });
        const edicao = await renomear(novo.uri, new vscode.Position(1, 1), "Dois");
        assert.ok(await vscode.workspace.applyEdit(edicao));
        assert.strictEqual(novo.getText(), "Funcao Dois(); { }\nDois();");
    });

    test("muda o código e o :bind do SQL, e só o nome", async () => {
        assert.ok(await vscode.workspace.applyEdit(await renomear(doc.uri, no_ncod, "nCodigo")));
        assert.strictEqual(
            doc.getText(),
            FONTE.replace("Numero nCod;", "Numero nCodigo;").replace(":NCOD", ":nCodigo").replace("nCod =", "nCodigo =")
        );
    });

    test("fora das pastas abertas, a função muda nos arquivos da pasta dela, com o que ainda não foi salvo", async () => {
        const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "lsp-renomear-"));
        const { window } = vscode;
        const original = window.showInformationMessage;
        const avisos: string[] = [];
        try {
            const gravar = (nome: string, texto: string) => {
                fs.writeFileSync(path.join(pasta, nome), texto);
                return vscode.Uri.file(path.join(pasta, nome));
            };
            const corpo = await vscode.workspace.openTextDocument(gravar("corpo.lsp", "Funcao Lancar(); { nX = 1; }"));
            gravar("salvo.lsp", "Lancar();");
            gravar("outro.lsp", "@ Lancar(); @");
            gravar("nota.txt", "Lancar();");
            const aberto = await vscode.workspace.openTextDocument(gravar("aberto.lsp", ""));
            const edicao = new vscode.WorkspaceEdit();
            edicao.insert(aberto.uri, new vscode.Position(0, 0), "Lancar();");
            await vscode.workspace.applyEdit(edicao);

            window.showInformationMessage = ((mensagem: string) => {
                avisos.push(mensagem);
                return Promise.resolve(undefined);
            }) as typeof window.showInformationMessage;
            const edicao_final = await renomear(corpo.uri, new vscode.Position(0, 9), "Salvar");
            const mudam = edicao_final.entries().map(([uri, trocas]) => `${path.basename(uri.fsPath)}:${trocas.length}`);
            assert.deepStrictEqual(mudam, ["corpo.lsp:1", "aberto.lsp:1", "salvo.lsp:1"]);
            assert.deepStrictEqual(avisos, ['"Lancar" muda também em: aberto.lsp, salvo.lsp.']);
            await vscode.window.showTextDocument(aberto);
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        } finally {
            window.showInformationMessage = original;
            await apagar(pasta);
        }
    });
});
