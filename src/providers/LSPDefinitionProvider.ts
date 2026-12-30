import * as vscode from "vscode";
import { LSPOffsetRange, find_function_definition } from "../parsers/lsp/FunctionScanner";

/* Ctrl+clique, F12 e Alt+F12 no nome de uma função do próprio arquivo */
export class LSPDefinitionProvider implements vscode.DefinitionProvider {
    provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.DefinitionLink[] {
        const def = find_function_definition(document.getText(), document.offsetAt(position));
        if (!def) return [];

        const to_range = (r: LSPOffsetRange) =>
            new vscode.Range(document.positionAt(r.start), document.positionAt(r.end));
        return def.targets.map((t) => ({
            originSelectionRange: to_range(def.origin),
            targetUri: document.uri,
            targetRange: to_range(t.range),
            targetSelectionRange: to_range(t.name),
        }));
    }
}
