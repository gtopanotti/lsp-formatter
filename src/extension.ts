// 'use strict';
import * as vscode from "vscode";
import { conferir_divergencias } from "./parsers/Validador";
import { LSPParser } from "./parsers/lsp/LSPParser";
import { unparse_global } from "./parsers/lsp/UnParser";
import { gerar_edicoes } from "./parsers/gerar_edicoes";
import { cancelar_cursores_pendentes, preservar_cursores } from "./preservar_cursores";
import { LSPDefinitionProvider } from "./providers/LSPDefinitionProvider";
import { LSPDocumentHighlightProvider } from "./providers/LSPDocumentHighlightProvider";
import { LSPDocumentSymbolProvider } from "./providers/LSPDocumentSymbolProvider";
import { LSPFoldingRangeProvider } from "./providers/LSPFoldingRangeProvider";
import { LSPReferenceProvider } from "./providers/LSPReferenceProvider";

export function activate(context: vscode.ExtensionContext) {
    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(
            "lsp",
            new LSPDocumentSymbolProvider()
        ),
        vscode.languages.registerDefinitionProvider("lsp", new LSPDefinitionProvider()),
        vscode.languages.registerReferenceProvider("lsp", new LSPReferenceProvider()),
        vscode.languages.registerDocumentHighlightProvider("lsp", new LSPDocumentHighlightProvider()),
        vscode.languages.registerFoldingRangeProvider("lsp", new LSPFoldingRangeProvider()),
        vscode.languages.registerDocumentFormattingEditProvider("lsp", {
            provideDocumentFormattingEdits: formatar,
        }),
        { dispose: cancelar_cursores_pendentes }
    );
}

/* Formata o documento recebido, que nem sempre é o do editor ativo (ex.: "Salvar todos" com
 * formatar ao salvar). Levar o cursor até o erro só vale para o editor que mostra o documento. */
function formatar(
    document: vscode.TextDocument,
    options: vscode.FormattingOptions
): vscode.TextEdit[] {
    const text = document.getText();

    try {
        const ast = new LSPParser(text).parse_toplevel();

        const unparsed = unparse_global(
            ast,
            document.eol == vscode.EndOfLine.CRLF ? "\r\n" : "\n",
            options.tabSize
        );

        const casados = conferir_divergencias(text, unparsed);
        const edicoes = gerar_edicoes(text, unparsed, casados);
        preservar_cursores(document, edicoes, unparsed);

        return edicoes.map((edicao) =>
            vscode.TextEdit.replace(
                new vscode.Range(
                    document.positionAt(edicao.inicio),
                    document.positionAt(edicao.fim)
                ),
                edicao.texto
            )
        );
    } catch (erro) {
        const mensagem = String(erro && erro.message ? erro.message : erro);
        vscode.window.showErrorMessage(mensagem);
        const ativo = vscode.window.activeTextEditor;
        if (ativo && ativo.document === document) posicionar_no_erro(ativo, mensagem);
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
