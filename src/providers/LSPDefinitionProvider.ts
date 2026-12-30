import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { Trecho, achar_definicao_de_funcao } from "../sintaxe/definicao";

/* Ctrl+clique, F12 e Alt+F12 no nome de uma função do próprio arquivo */
export class LSPDefinitionProvider implements vscode.DefinitionProvider {
    provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.DefinitionLink[] {
        const arvore = analisar(document.getText());
        const definicao = achar_definicao_de_funcao(arvore, document.offsetAt(position));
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
