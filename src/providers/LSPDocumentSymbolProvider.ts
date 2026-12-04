import * as vscode from "vscode";
import { scan_functions } from "../parsers/lsp/FunctionScanner";

/* Alimenta a "Estrutura do código" (Outline), o breadcrumb e o Ctrl+Shift+O */
export class LSPDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
        return scan_functions(document.getText()).map((f) => {
            const range = new vscode.Range(
                document.positionAt(f.start),
                document.positionAt(f.end)
            );
            const selectionRange = new vscode.Range(
                document.positionAt(f.nameStart),
                document.positionAt(f.nameEnd)
            );
            return new vscode.DocumentSymbol(
                f.name,
                f.params,
                vscode.SymbolKind.Function,
                range,
                selectionRange
            );
        });
    }
}
