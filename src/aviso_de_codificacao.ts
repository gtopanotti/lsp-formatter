import * as path from "path";
import * as vscode from "vscode";
import { e_fonte_do_usuario } from "./arquivos";
import { codificacao_trocada } from "./decodificar";

/* Como o VS Code as chama */
const NO_VSCODE = { ["UTF-8"]: "utf8", ["Windows 1252"]: "windows1252" };

/* O segundo parâmetro existe a partir do VS Code 1.100, como o "encoding" do documento */
type AbrirCom = (uri: vscode.Uri, opcoes: { encoding: string }) => Thenable<vscode.TextDocument>;

/* Avisa quando o VS Code abriu um fonte LSP na codificação errada: os acentos aparecem trocados, e salvar perde os
 * originais. Acontece com o ".lsp" em Windows-1252 e com o fonte de pacote que alguém gravou em UTF-8. */
export class AvisoDeCodificacao implements vscode.Disposable {
    private readonly conferidos = new WeakSet<vscode.TextDocument>();
    /* Os visíveis, e não todo documento aberto: o Ctrl+mouse abre e fecha outros arquivos sem mostrar */
    private readonly evento = vscode.window.onDidChangeVisibleTextEditors((editores) => this.conferir_todos(editores));

    constructor() {
        this.conferir_todos(vscode.window.visibleTextEditors);
    }

    private conferir_todos(editores: readonly vscode.TextEditor[]) {
        for (const { document } of editores) {
            if (this.conferidos.has(document) || document.isDirty || document.isUntitled) continue;
            if (!e_fonte_do_usuario(document)) continue;
            this.conferidos.add(document);
            conferir(document);
        }
    }

    dispose() {
        this.evento.dispose();
    }
}

async function conferir(document: vscode.TextDocument) {
    const aberto = document.getText();
    if (!/[\u0080-\uffff]/.test(aberto)) return;
    let certa: ReturnType<typeof codificacao_trocada>;
    try {
        certa = codificacao_trocada(aberto, await vscode.workspace.fs.readFile(document.uri));
    } catch {
        return; // * Apagado ou sem permissão
    }
    if (!certa) return;

    const reabrir = `Reabrir em ${certa}`;
    const escolha = await vscode.window.showWarningMessage(
        `Os acentos de "${path.basename(document.fileName)}" aparecem trocados: o arquivo está em ${certa} e foi ` +
            "aberto em outra codificação. Reabra antes de alterar: salvar assim pode perder os acentos.",
        reabrir
    );
    if (escolha !== reabrir) return;
    if ("encoding" in document && !document.isDirty) {
        await (vscode.workspace.openTextDocument as AbrirCom)(document.uri, { encoding: NO_VSCODE[certa] });
        return;
    }
    // * A lista do próprio VS Code, que também diz por que não reabre o que já foi alterado
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand("workbench.action.editor.changeEncoding");
}
