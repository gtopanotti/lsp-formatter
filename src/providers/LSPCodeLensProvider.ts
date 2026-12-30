import * as path from "path";
import * as vscode from "vscode";
import { achar_identificadores, escrever_dica, escrever_titulo } from "../sintaxe/identificadores";

const CONFIGURACAO = "fichaDoIdentificador";

/* Acima da primeira linha, a ficha do identificador de regra que está no nome do arquivo. Clicar abre a página. */
export class LSPCodeLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
    private readonly mudanca = new vscode.EventEmitter<void>();
    readonly onDidChangeCodeLenses = this.mudanca.event;
    private readonly evento = vscode.workspace.onDidChangeConfiguration((mudanca) => {
        if (mudanca.affectsConfiguration(`lsp.${CONFIGURACAO}`)) this.mudanca.fire();
    });

    provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        if (!vscode.workspace.getConfiguration("lsp", document).get<boolean>(CONFIGURACAO)) return [];
        const primeira_linha = new vscode.Range(0, 0, 0, 0);
        return achar_identificadores(path.posix.basename(document.uri.path)).map((identificador) => {
            const { url } = identificador;
            return new vscode.CodeLens(primeira_linha, {
                // * O VS Code come o espaço comum antes do ícone
                title: escrever_titulo(identificador) + (url ? "\u00a0$(link-external)" : ""),
                tooltip: escrever_dica(identificador),
                // * Sem comando, o título é só texto
                command: url ? "vscode.open" : "",
                arguments: url ? [vscode.Uri.parse(url)] : undefined,
            });
        });
    }

    dispose() {
        this.evento.dispose();
        this.mudanca.dispose();
    }
}
