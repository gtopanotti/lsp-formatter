// 'use strict';
import * as vscode from "vscode";
import { LINGUAGENS } from "./arquivos";
import { AvisoDeCodificacao } from "./aviso_de_codificacao";
import { BuscaDoCorpo } from "./busca_do_corpo";
import { FuncoesDasPastas } from "./funcoes_das_pastas";
import { IndiceDeFuncoes } from "./indice_de_funcoes";
import { cancelar_cursores_pendentes } from "./preservar_cursores";
import { LSPCodeActionProvider } from "./providers/LSPCodeActionProvider";
import { LSPCodeLensProvider } from "./providers/LSPCodeLensProvider";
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
    const busca = new BuscaDoCorpo();
    const diagnosticos = new LSPDiagnostics(busca);
    const formatador = new LSPFormattingProvider(diagnosticos);
    const indice = new IndiceDeFuncoes();
    const funcoes = new FuncoesDasPastas(busca);
    const ficha = new LSPCodeLensProvider();
    context.subscriptions.push(
        diagnosticos,
        indice,
        busca,
        funcoes,
        ficha,
        new AvisoDeCodificacao(),
        vscode.languages.registerDocumentSymbolProvider(LINGUAGENS, new LSPDocumentSymbolProvider()),
        vscode.languages.registerDefinitionProvider(LINGUAGENS, new LSPDefinitionProvider(busca)),
        vscode.languages.registerReferenceProvider(LINGUAGENS, new LSPReferenceProvider(busca)),
        vscode.languages.registerRenameProvider(LINGUAGENS, new LSPRenameProvider(busca)),
        vscode.languages.registerDocumentHighlightProvider(LINGUAGENS, new LSPDocumentHighlightProvider()),
        vscode.languages.registerFoldingRangeProvider(LINGUAGENS, new LSPFoldingRangeProvider()),
        vscode.languages.registerHoverProvider(LINGUAGENS, new LSPHoverProvider(busca)),
        vscode.languages.registerSignatureHelpProvider(LINGUAGENS, new LSPSignatureHelpProvider(busca), "(", ","),
        vscode.languages.registerCompletionItemProvider(LINGUAGENS, new LSPCompletionItemProvider(funcoes), ":", "."),
        vscode.languages.registerCodeLensProvider(LINGUAGENS, ficha),
        vscode.languages.registerCodeActionsProvider(LINGUAGENS, new LSPCodeActionProvider(), LSPCodeActionProvider.DADOS),
        vscode.languages.registerWorkspaceSymbolProvider(new LSPWorkspaceSymbolProvider(indice)),
        vscode.languages.registerDocumentFormattingEditProvider(LINGUAGENS, formatador),
        vscode.languages.registerDocumentRangeFormattingEditProvider(LINGUAGENS, formatador),
        vscode.commands.registerTextEditorCommand("lsp.formatarFuncao", (editor, edicao) =>
            formatador.formatar_funcao(editor, edicao)
        ),
        { dispose: cancelar_cursores_pendentes }
    );
}

export function deactivate() {}
