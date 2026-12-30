import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { achar_ocorrencias } from "../sintaxe/ocorrencias";

/* Destaca as ocorrências do nome sob o cursor: sem diferenciar maiúsculas, com o ":variavel" do SQL
 * e sem a variável de mesmo nome de outra função. */
export class LSPDocumentHighlightProvider implements vscode.DocumentHighlightProvider {
    provideDocumentHighlights(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.DocumentHighlight[] | undefined {
        const arvore = analisar(document.getText());
        const achadas = achar_ocorrencias(arvore, document.offsetAt(position));
        // * Em palavra-chave, coluna ou comentário, undefined (e não []) mantém o destaque por texto do VS Code
        return achadas?.todas.map(
            (o) =>
                new vscode.DocumentHighlight(
                    new vscode.Range(document.positionAt(o.inicio), document.positionAt(o.fim))
                )
        );
    }
}
