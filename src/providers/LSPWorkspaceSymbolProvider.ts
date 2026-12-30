import * as vscode from "vscode";
import { IndiceDeFuncoes } from "../indice_de_funcoes";

/* Ctrl+T: as funções implementadas nos arquivos das pastas abertas. O VS Code escreve ao lado do nome o caminho do
 * arquivo, que é o que separa as de mesmo nome, e filtra por ele a partir da segunda palavra ("gravar pedido"). Por isso
 * o contêiner fica vazio: seria escrito antes do caminho e, com ele, a função sumiria do Ctrl+P que mostra símbolos. */
export class LSPWorkspaceSymbolProvider implements vscode.WorkspaceSymbolProvider {
    constructor(private readonly indice: IndiceDeFuncoes) {}

    async provideWorkspaceSymbols(digitado: string, token: vscode.CancellationToken): Promise<vscode.SymbolInformation[]> {
        const achadas = await this.indice.procurar(digitado, token);
        return achadas.map(({ uri, nome, linha, coluna }) => {
            const faixa = new vscode.Range(linha, coluna, linha, coluna + nome.length);
            return new vscode.SymbolInformation(nome, vscode.SymbolKind.Function, "", new vscode.Location(uri, faixa));
        });
    }
}
