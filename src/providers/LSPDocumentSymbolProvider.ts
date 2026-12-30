import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { Simbolo, TipoSimbolo, listar_simbolos } from "../sintaxe/simbolos";

/* O ícone e o filtro da Estrutura do código (menu "..." do painel) saem daqui */
const TIPOS: Record<TipoSimbolo, vscode.SymbolKind> = {
    funcao: vscode.SymbolKind.Function,
    variavel: vscode.SymbolKind.Variable,
    constante: vscode.SymbolKind.Constant,
    cursor: vscode.SymbolKind.Struct,
    lista: vscode.SymbolKind.Array,
    servico: vscode.SymbolKind.Interface,
    rotulo: vscode.SymbolKind.Key,
};

/* Alimenta a "Estrutura do código" (Outline), o breadcrumb e o Ctrl+Shift+O */
export class LSPDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
        const texto = document.getText();
        const converter = (s: Simbolo): vscode.DocumentSymbol => {
            const simbolo = new vscode.DocumentSymbol(
                s.nome,
                s.detalhe,
                TIPOS[s.tipo],
                new vscode.Range(document.positionAt(s.inicio), document.positionAt(s.fim)),
                new vscode.Range(document.positionAt(s.inicio_nome), document.positionAt(s.fim_nome))
            );
            simbolo.children = s.filhos.map(converter);
            return simbolo;
        };
        return listar_simbolos(texto, analisar(texto)).map(converter);
    }
}
