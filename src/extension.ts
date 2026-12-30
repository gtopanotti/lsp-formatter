// 'use strict';
import * as vscode from "vscode";
import { IndiceDeFuncoes } from "./indice_de_funcoes";
import { cancelar_cursores_pendentes } from "./preservar_cursores";
import { LSPCompletionItemProvider } from "./providers/LSPCompletionItemProvider";
import { LSPDefinitionProvider } from "./providers/LSPDefinitionProvider";
import { LSPDiagnostics } from "./providers/LSPDiagnostics";
import { LSPDocumentHighlightProvider } from "./providers/LSPDocumentHighlightProvider";
import { LSPDocumentSymbolProvider } from "./providers/LSPDocumentSymbolProvider";
import { LSPFoldingRangeProvider } from "./providers/LSPFoldingRangeProvider";
import { LSPFormattingProvider } from "./providers/LSPFormattingProvider";
import { LSPHoverProvider } from "./providers/LSPHoverProvider";
import { LSPReferenceProvider } from "./providers/LSPReferenceProvider";
import { LSPRenameProvider } from "./providers/LSPRenameProvider";
import { LSPSignatureHelpProvider } from "./providers/LSPSignatureHelpProvider";
import { LSPWorkspaceSymbolProvider } from "./providers/LSPWorkspaceSymbolProvider";

export function activate(context: vscode.ExtensionContext) {
    const diagnosticos = new LSPDiagnostics();
    const formatador = new LSPFormattingProvider(diagnosticos);
    const indice = new IndiceDeFuncoes();
    context.subscriptions.push(
        diagnosticos,
        indice,
        vscode.languages.registerDocumentSymbolProvider(
            "lsp",
            new LSPDocumentSymbolProvider()
        ),
        vscode.languages.registerDefinitionProvider("lsp", new LSPDefinitionProvider()),
        vscode.languages.registerReferenceProvider("lsp", new LSPReferenceProvider()),
        vscode.languages.registerRenameProvider("lsp", new LSPRenameProvider()),
        vscode.languages.registerDocumentHighlightProvider("lsp", new LSPDocumentHighlightProvider()),
        vscode.languages.registerFoldingRangeProvider("lsp", new LSPFoldingRangeProvider()),
        vscode.languages.registerHoverProvider("lsp", new LSPHoverProvider()),
        vscode.languages.registerSignatureHelpProvider("lsp", new LSPSignatureHelpProvider(), "(", ","),
        vscode.languages.registerCompletionItemProvider("lsp", new LSPCompletionItemProvider(), ":", "."),
        vscode.languages.registerWorkspaceSymbolProvider(new LSPWorkspaceSymbolProvider(indice)),
        vscode.languages.registerDocumentFormattingEditProvider("lsp", formatador),
        vscode.languages.registerDocumentRangeFormattingEditProvider("lsp", formatador),
        vscode.commands.registerTextEditorCommand("lsp.formatarFuncao", (editor, edicao) =>
            formatador.formatar_funcao(editor, edicao)
        ),
        { dispose: cancelar_cursores_pendentes }
    );
}

export function deactivate() {}
