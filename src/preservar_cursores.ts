import * as vscode from "vscode";
import { Edicao, mover_offset } from "./parsers/gerar_edicoes";

let pendente: vscode.Disposable | undefined;

export function cancelar_cursores_pendentes() {
    pendente?.dispose();
    pendente = undefined;
}

/* O VS Code mantém os cursores sozinho enquanto a formatação tem menos de 1.000 edições. Daí para
 * cima ele junta todas em uma só (_reduceOperations, no modelo de texto) e os cursores ficam no
 * offset antigo, centenas de linhas longe de onde estavam. Aqui se guarda a posição deles antes e,
 * quando o texto formatado entra no documento, se corrige o que saiu da linha.
 *
 * Vale para todos os cursores e para todos os editores que mostram o documento (editor dividido). */
export function preservar_cursores(
    document: vscode.TextDocument,
    edicoes: Edicao[],
    formatado: string
) {
    cancelar_cursores_pendentes();
    if (!edicoes.length) return;

    const editores = vscode.window.visibleTextEditors
        .filter((editor) => editor.document === document)
        .map((editor) => ({
            editor,
            selecoes: editor.selections.map((s) => ({
                ancora: document.offsetAt(s.anchor),
                cursor: document.offsetAt(s.active),
            })),
            na_tela: editor.visibleRanges.some((r) => r.contains(editor.selection.active)),
        }));
    if (!editores.length) return;

    pendente = vscode.workspace.onDidChangeTextDocument((mudanca) => {
        if (mudanca.document !== document || !mudanca.contentChanges.length) return;
        cancelar_cursores_pendentes();

        // * A primeira mudança não foi a formatação (cancelada, ou o usuário continuou digitando)
        if (document.getText() !== formatado) return;

        const posicao = (offset: number) => document.positionAt(mover_offset(edicoes, offset));
        for (const { editor, selecoes, na_tela } of editores) {
            const novas = selecoes.map(
                (s) => new vscode.Selection(posicao(s.ancora), posicao(s.cursor))
            );
            if (mesmas_linhas(editor.selections, novas)) continue;

            editor.selections = novas;
            if (na_tela)
                editor.revealRange(
                    new vscode.Range(novas[0].active, novas[0].active),
                    vscode.TextEditorRevealType.InCenterIfOutsideViewport
                );
        }
    });
}

function mesmas_linhas(atuais: readonly vscode.Selection[], novas: vscode.Selection[]) {
    return (
        atuais.length === novas.length &&
        novas.every(
            (s, i) =>
                s.active.line === atuais[i].active.line && s.anchor.line === atuais[i].anchor.line
        )
    );
}
