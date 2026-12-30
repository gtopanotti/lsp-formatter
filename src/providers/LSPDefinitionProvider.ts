import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { achar_definicao } from "../sintaxe/definicao";
import { Trecho } from "../sintaxe/ocorrencias";

/* Ctrl+clique, F12 e Alt+F12 em função, variável, cursor ou rótulo do próprio arquivo */
export class LSPDefinitionProvider implements vscode.DefinitionProvider {
    provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.DefinitionLink[] {
        const arvore = analisar(document.getText());
        const definicao = achar_definicao(arvore, document.offsetAt(position));
        if (!definicao) return [];

        const to_range = (t: Trecho) =>
            new vscode.Range(document.positionAt(t.inicio), document.positionAt(t.fim));
        return definicao.destinos.map((d) => ({
            originSelectionRange: to_range(definicao.origem),
            targetUri: document.uri,
            targetRange: to_range(d.trecho),
            targetSelectionRange: to_range(d.nome),
        }));
    }
}
