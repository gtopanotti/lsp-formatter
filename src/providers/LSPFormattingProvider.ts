import * as path from "path";
import * as vscode from "vscode";
import { Formatador, formatar } from "../parsers/formatar";
import { CodigoRecusado, formatar_trecho } from "../parsers/formatar_trecho";
import { Edicao, gerar_edicoes } from "../parsers/gerar_edicoes";
import { preservar_cursores } from "../preservar_cursores";
import { analisar } from "../sintaxe/analisar";
import { Trecho } from "../sintaxe/ocorrencias";
import { funcao_no_cursor } from "../sintaxe/trecho";
import { LSPDiagnostics } from "./LSPDiagnostics";

/* "Formatar Documento", "Formatar Seleção" (que o VS Code usa também ao colar e em "Formatar Linhas Modificadas") e
 * "Formatar a função atual" */
export class LSPFormattingProvider
    implements vscode.DocumentFormattingEditProvider, vscode.DocumentRangeFormattingEditProvider
{
    constructor(private readonly diagnosticos: LSPDiagnostics) {}

    /* O documento recebido nem sempre é o do editor ativo (ex.: "Salvar todos" com formatar ao salvar) */
    provideDocumentFormattingEdits(document: vscode.TextDocument, options: vscode.FormattingOptions): vscode.TextEdit[] {
        const original = document.getText();
        const formatador = formatador_de(document);
        try {
            const { texto, casados } = formatar(formatador, original, eol_de(document), options.tabSize, {
                formatar_sql: formata_sql_em(document),
            });
            return aplicaveis(document, gerar_edicoes(original, texto, casados), texto);
        } catch (erro) {
            const sintaxe = this.diagnosticos.atualizar(document).find((p) => p.codigo === "sintaxe");
            const recusa = sintaxe
                ? new CodigoRecusado(
                      `${sintaxe.mensagem} (linha ${document.positionAt(sintaxe.inicio).line + 1})`,
                      sintaxe.inicio
                  )
                : erro;
            avisar_que_nao_formatou(document, "", recusa, true);
            return [];
        }
    }

    provideDocumentRangeFormattingEdits(
        document: vscode.TextDocument,
        range: vscode.Range,
        options: vscode.FormattingOptions
    ): vscode.TextEdit[] {
        // * O VS Code não diz quem chamou. Só é certo que o usuário pediu para formatar este trecho quando é o que ele
        // * selecionou; ao colar e nas linhas modificadas, não é
        const pedido = editores_de(document).some((e) => e.selections.some((s) => !s.isEmpty && s.isEqual(range)));
        // * Sem seleção, a linha do cursor, como faz o "Formatar Seleção"
        const { start, end } = range.isEmpty ? document.lineAt(range.start.line).range : range;
        const trecho = { inicio: document.offsetAt(start), fim: document.offsetAt(end) };
        return this.formatar_trecho(document, trecho, options.tabSize, pedido);
    }

    /* As alterações vão em "edicao", que o VS Code aplica quando o comando termina */
    formatar_funcao(editor: vscode.TextEditor, edicao: vscode.TextEditorEdit) {
        const { document } = editor;
        const texto = document.getText();
        const funcao = funcao_no_cursor(texto, analisar(texto), document.offsetAt(editor.selection.active));
        if (!funcao) {
            vscode.window.setStatusBarMessage("$(warning) O cursor não está dentro de uma função", 5000);
            return;
        }
        for (const { range, newText } of this.formatar_trecho(document, funcao, Number(editor.options.tabSize), true))
            edicao.replace(range, newText);
    }

    /* Se o usuário não pediu, só mexe nas linhas do trecho: colar um "Se (nX = 1)" não pode mudar o comando de baixo */
    private formatar_trecho(document: vscode.TextDocument, trecho: Trecho, tamanho_tab: number, pedido: boolean) {
        try {
            const { edicoes, texto, recusa } = formatar_trecho(document.getText(), trecho, {
                formatador: formatador_de(document),
                eol: eol_de(document),
                tamanho_tab,
                formatar_sql: formata_sql_em(document),
                so_as_linhas: !pedido,
            });
            if (recusa) avisar_que_nao_formatou(document, "Parte do trecho de ", recusa, false);
            return aplicaveis(document, edicoes, texto);
        } catch (erro) {
            this.diagnosticos.atualizar(document);
            avisar_que_nao_formatou(document, "Trecho de ", erro, pedido);
            return [];
        }
    }
}

function formatador_de(document: vscode.TextDocument): Formatador {
    return vscode.workspace.getConfiguration("lsp", document).get<Formatador>("formatador", "novo");
}

function formata_sql_em(document: vscode.TextDocument): boolean {
    return vscode.workspace.getConfiguration("lsp", document).get<boolean>("formatarSql", true);
}

function eol_de(document: vscode.TextDocument): "\r\n" | "\n" {
    return document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
}

function editores_de(document: vscode.TextDocument): vscode.TextEditor[] {
    return vscode.window.visibleTextEditors.filter((editor) => editor.document === document);
}

/* "formatado" é o documento inteiro depois das edições */
function aplicaveis(document: vscode.TextDocument, edicoes: Edicao[], formatado: string): vscode.TextEdit[] {
    preservar_cursores(document, edicoes, formatado);
    return edicoes.map(({ inicio, fim, texto }) =>
        vscode.TextEdit.replace(new vscode.Range(document.positionAt(inicio), document.positionAt(fim)), texto)
    );
}

/* Com erro de sintaxe, o motivo já está sublinhado: basta a barra de status. A caixa de mensagem fica
 * para quando não há nada sublinhado: o parser e o Validador do formatador atual recusam alguns fontes
 * sem erro e, no novo, a conferência do texto formatado não passou. O nome do arquivo vai junto por causa
 * do "Salvar todos". Levar o cursor até o lugar só vale para o editor que mostra o documento.
 *
 * Quando o usuário não pediu para formatar (ao colar, nas linhas modificadas), nem caixa nem cursor: só a barra. */
function avisar_que_nao_formatou(document: vscode.TextDocument, oque: string, erro: Error, pedido: boolean) {
    const titulo = `${oque}${path.basename(document.fileName)} não foi formatado`;
    const mensagem = String(erro?.message || erro);
    const na_barra = (texto: string) => vscode.window.setStatusBarMessage(`$(warning) ${texto}`, 10000);
    const ativo = vscode.window.activeTextEditor;
    const editor = pedido && ativo && ativo.document === document ? ativo : undefined;

    if (erro instanceof CodigoRecusado) {
        na_barra(`${titulo}: ${mensagem}`);
        // * Com o erro já na tela, o cursor fica onde se está digitando
        const pos = document.positionAt(erro.onde);
        if (editor && !editor.visibleRanges.some((r) => r.contains(pos))) levar_cursor(editor, pos);
        return;
    }

    const motivo =
        formatador_de(document) === "novo"
            ? "Por segurança, nada foi alterado"
            : "O formatador não conseguiu ler este código, que pode estar certo";
    const completa = `${titulo}. ${motivo}: ${mensagem}`;
    if (!pedido) {
        na_barra(completa);
        return;
    }
    vscode.window.showErrorMessage(completa);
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
