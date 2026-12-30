// 'use strict';
import * as vscode from "vscode";
import { conferir_divergencias } from "./parsers/Validador";
import { LSPParser } from "./parsers/lsp/LSPParser";
import { unparse_global } from "./parsers/lsp/UnParser";
import { get_text_edits } from "./parsers/get_text_edits";
import { LSPDefinitionProvider } from "./providers/LSPDefinitionProvider";
import { LSPDocumentSymbolProvider } from "./providers/LSPDocumentSymbolProvider";

export function activate(context: vscode.ExtensionContext) {
    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(
            "lsp",
            new LSPDocumentSymbolProvider()
        ),
        vscode.languages.registerDefinitionProvider("lsp", new LSPDefinitionProvider()),
        vscode.languages.registerDocumentFormattingEditProvider("lsp", {
            provideDocumentFormattingEdits: formatar,
        })
    );
}

/* Formata o documento recebido, que nem sempre é o do editor ativo (ex.: "Salvar todos" com
 * formatar ao salvar). Cursor e mensagem de erro só valem para o editor que mostra o documento. */
function formatar(
    document: vscode.TextDocument,
    options: vscode.FormattingOptions
): vscode.TextEdit[] {
    const text = document.getText();
    const ativo = vscode.window.activeTextEditor;
    const editor = ativo && ativo.document === document ? ativo : undefined;

    let current_position = undefined;
    if (editor) {
        current_position = {
            line: editor.selection.active.line,
            character: editor.selection.active.character,
        };
    }

    try {
        const ast = new LSPParser(text).parse_toplevel();

        const unparsed = unparse_global(
            ast,
            document.eol == vscode.EndOfLine.CRLF ? "\r\n" : "\n",
            options.tabSize
        );

        const new_selection = conferir_divergencias(
            text,
            unparsed,
            current_position
        );

        return get_text_edits(
            current_position,
            new_selection,
            document,
            unparsed
        );
    } catch (erro) {
        const mensagem = String(erro && erro.message ? erro.message : erro);
        vscode.window.showErrorMessage(mensagem);
        if (editor) posicionar_no_erro(editor, mensagem);
        return [];
    }
}

/* A mensagem do parser termina em "(linha:coluna)"; leva o cursor até lá */
function posicionar_no_erro(editor: vscode.TextEditor, mensagem: string) {
    const resultado = mensagem.match(/\(([^)]*)\)[^(]*$/);
    if (!resultado) return;

    const [linha, coluna] = resultado[1].trim().split(":").map(Number);
    if (isNaN(linha) || isNaN(coluna)) return;

    const pos = editor.document.validatePosition(
        new vscode.Position(Math.max(linha - 1, 0), Math.max(coluna - 1, 0))
    );
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(
        new vscode.Range(pos, pos),
        vscode.TextEditorRevealType.InCenterIfOutsideViewport
    );
}

export function deactivate() {}
