import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { achar_ocorrencias } from "../sintaxe/ocorrencias";

/* Shift+F12 e "Localizar Todas as Referências", no próprio arquivo. Inclui o ":variavel" do SQL. */
export class LSPReferenceProvider implements vscode.ReferenceProvider {
    provideReferences(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.ReferenceContext
    ): vscode.Location[] {
        const arvore = analisar(document.getText());
        const achadas = achar_ocorrencias(arvore, document.offsetAt(position));
        if (!achadas) return [];

        return achadas.todas
            .filter((o) => context.includeDeclaration || o.papel === "uso")
            .map(
                (o) =>
                    new vscode.Location(
                        document.uri,
                        new vscode.Range(document.positionAt(o.inicio), document.positionAt(o.fim))
                    )
            );
    }
}
