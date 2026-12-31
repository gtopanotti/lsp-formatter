import * as vscode from "vscode";
import { listar_correcoes } from "../sintaxe/correcoes";
import { faixa_do_problema, ler_problemas } from "./LSPDiagnostics";

/* A lâmpada nos erros e avisos sublinhados (Ctrl+.) */
export class LSPCodeActionProvider implements vscode.CodeActionProvider {
    static readonly DADOS: vscode.CodeActionProviderMetadata = {
        providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    };

    provideCodeActions(
        documento: vscode.TextDocument,
        _: vscode.Range,
        { diagnostics }: vscode.CodeActionContext
    ): vscode.CodeAction[] {
        const nossos = diagnostics.filter((d) => d.source === "LSP");
        // * O VS Code pergunta a cada movimento do cursor, e quase sempre não há nada sublinhado nele
        if (!nossos.length) return [];

        const { texto, arvore, problemas } = ler_problemas(documento);
        const eol = documento.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
        return nossos.flatMap((sublinhado) => {
            // * Logo depois de digitar, o sublinhado ainda é o do texto anterior, e pode já não haver o problema
            const problema = problemas.find(
                (p) =>
                    p.codigo === sublinhado.code &&
                    p.mensagem === sublinhado.message &&
                    faixa_do_problema(documento, p).isEqual(sublinhado.range)
            );
            const correcoes = problema ? listar_correcoes(texto, arvore, problema, eol) : [];
            const acoes = correcoes.map(({ titulo, trocas, preferida }) => {
                const acao = new vscode.CodeAction(titulo, vscode.CodeActionKind.QuickFix);
                acao.edit = new vscode.WorkspaceEdit();
                for (const { inicio, fim, texto: novo } of trocas) {
                    const faixa = new vscode.Range(documento.positionAt(inicio), documento.positionAt(fim));
                    acao.edit.replace(documento.uri, faixa, novo);
                }
                acao.isPreferred = preferida;
                return acao;
            });
            if (sublinhado.code !== "sintaxe") acoes.push(configurar_o_aviso(String(sublinhado.code)));
            for (const acao of acoes) acao.diagnostics = [sublinhado];
            return acoes;
        });
    }
}

/* Abre a configuração que desliga a regra, sem mudar nada */
function configurar_o_aviso(regra: string): vscode.CodeAction {
    const acao = new vscode.CodeAction(`Configurar o aviso "${regra}"`, vscode.CodeActionKind.QuickFix);
    acao.command = {
        command: "workbench.action.openSettings",
        title: "Abrir as configurações",
        arguments: [`lsp.avisos.${regra}`],
    };
    return acao;
}
