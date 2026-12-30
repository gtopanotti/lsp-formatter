import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { achar_informacao } from "../sintaxe/informacao";
import { bloco_de_codigo, documentar_funcao } from "./documentacao";

/* Mouse sobre o nome: assinatura da função, nativa ou do arquivo, e tipo da variável ou do cursor */
export class LSPHoverProvider implements vscode.HoverProvider {
    provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
        const texto = document.getText();
        const informacao = achar_informacao(texto, analisar(texto), document.offsetAt(position));
        if (!informacao) return undefined;

        const { origem, funcao, declaracoes } = informacao;
        return new vscode.Hover(
            funcao ? documentar_funcao(funcao) : bloco_de_codigo(declaracoes.join("\n")),
            new vscode.Range(document.positionAt(origem.inicio), document.positionAt(origem.fim))
        );
    }
}
