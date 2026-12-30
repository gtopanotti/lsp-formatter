// 'use strict';
import * as path from "path";
import * as vscode from "vscode";
import { IndiceDeFuncoes } from "./indice_de_funcoes";
import { Formatador, formatar } from "./parsers/formatar";
import { gerar_edicoes } from "./parsers/gerar_edicoes";
import { cancelar_cursores_pendentes, preservar_cursores } from "./preservar_cursores";
import { LSPCompletionItemProvider } from "./providers/LSPCompletionItemProvider";
import { LSPDefinitionProvider } from "./providers/LSPDefinitionProvider";
import { LSPDiagnostics } from "./providers/LSPDiagnostics";
import { LSPDocumentHighlightProvider } from "./providers/LSPDocumentHighlightProvider";
import { LSPDocumentSymbolProvider } from "./providers/LSPDocumentSymbolProvider";
import { LSPFoldingRangeProvider } from "./providers/LSPFoldingRangeProvider";
import { LSPHoverProvider } from "./providers/LSPHoverProvider";
import { LSPReferenceProvider } from "./providers/LSPReferenceProvider";
import { LSPRenameProvider } from "./providers/LSPRenameProvider";
import { LSPSignatureHelpProvider } from "./providers/LSPSignatureHelpProvider";
import { LSPWorkspaceSymbolProvider } from "./providers/LSPWorkspaceSymbolProvider";

export function activate(context: vscode.ExtensionContext) {
    const diagnosticos = new LSPDiagnostics();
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
        vscode.languages.registerDocumentFormattingEditProvider("lsp", {
            provideDocumentFormattingEdits: (document, options) =>
                formatar_documento(document, options, diagnosticos),
        }),
        { dispose: cancelar_cursores_pendentes }
    );
}

/* Formata o documento recebido, que nem sempre é o do editor ativo (ex.: "Salvar todos" com
 * formatar ao salvar). */
function formatar_documento(
    document: vscode.TextDocument,
    options: vscode.FormattingOptions,
    diagnosticos: LSPDiagnostics
): vscode.TextEdit[] {
    const original = document.getText();
    const formatador = vscode.workspace
        .getConfiguration("lsp", document)
        .get<Formatador>("formatador", "atual");

    try {
        const { texto, casados } = formatar(
            formatador,
            original,
            document.eol == vscode.EndOfLine.CRLF ? "\r\n" : "\n",
            options.tabSize
        );
        const edicoes = gerar_edicoes(original, texto, casados);
        preservar_cursores(document, edicoes, texto);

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
        avisar_que_nao_formatou(document, mensagem, formatador, diagnosticos);
        return [];
    }
}

/* Com erro de sintaxe, o motivo já está sublinhado: basta a barra de status. A caixa de mensagem fica
 * para quando não há nada sublinhado: o parser e o Validador do formatador atual recusam alguns fontes
 * sem erro e, no novo, a conferência do texto formatado não passou. O nome do arquivo vai junto por causa
 * do "Salvar todos". Levar o cursor até o lugar só vale para o editor que mostra o documento. */
function avisar_que_nao_formatou(
    document: vscode.TextDocument,
    mensagem: string,
    formatador: Formatador,
    diagnosticos: LSPDiagnostics
) {
    const nome = path.basename(document.fileName);
    const ativo = vscode.window.activeTextEditor;
    const editor = ativo && ativo.document === document ? ativo : undefined;

    const erro = diagnosticos.atualizar(document).find((p) => p.codigo === "sintaxe");
    if (erro) {
        const pos = document.positionAt(erro.inicio);
        vscode.window.setStatusBarMessage(
            `$(warning) ${nome} não foi formatado: ${erro.mensagem} (linha ${pos.line + 1})`,
            10000
        );
        // * Com o erro já na tela, o cursor fica onde se está digitando
        if (editor && !editor.visibleRanges.some((r) => r.contains(pos))) levar_cursor(editor, pos);
        return;
    }

    const motivo =
        formatador === "novo"
            ? "Por segurança, nada foi alterado"
            : "O formatador não conseguiu ler este código, que pode estar certo";
    vscode.window.showErrorMessage(`${nome} não foi formatado. ${motivo}: ${mensagem}`);
    // * A mensagem termina em "(linha:coluna)"
    const local = mensagem.match(/\((\d+):(\d+)\)$/);
    if (editor && local) {
        const pos = new vscode.Position(Math.max(+local[1] - 1, 0), Math.max(+local[2] - 1, 0));
        levar_cursor(editor, document.validatePosition(pos));
    }
}

function levar_cursor(editor: vscode.TextEditor, pos: vscode.Position) {
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(
        new vscode.Range(pos, pos),
        vscode.TextEditorRevealType.InCenterIfOutsideViewport
    );
}

export function deactivate() {}
