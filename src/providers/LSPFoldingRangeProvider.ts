import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { listar_dobras } from "../sintaxe/dobras";

/* Setas de dobrar na margem do editor. Com este provider, o VS Code deixa de dobrar por indentação. */
export class LSPFoldingRangeProvider implements vscode.FoldingRangeProvider {
    provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
        const texto = document.getText();
        return listar_dobras(texto, analisar(texto)).map(
            (d) =>
                new vscode.FoldingRange(
                    d.inicio,
                    d.fim,
                    d.tipo === "comentario" ? vscode.FoldingRangeKind.Comment : undefined
                )
        );
    }
}
