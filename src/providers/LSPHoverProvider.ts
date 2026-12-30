import * as vscode from "vscode";
import { BuscaDoCorpo } from "../busca_do_corpo";
import { analisar } from "../sintaxe/analisar";
import { achar_informacao } from "../sintaxe/informacao";
import { bloco_de_codigo, documentar_funcao } from "./documentacao";

/* Mouse sobre o nome: assinatura da função, nativa, do arquivo ou de outro, e tipo da variável ou do cursor */
export class LSPHoverProvider implements vscode.HoverProvider {
    constructor(private readonly busca: BuscaDoCorpo) {}

    async provideHover(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): Promise<vscode.Hover | undefined> {
        const texto = document.getText();
        const informacao = achar_informacao(texto, analisar(texto), document.offsetAt(position));
        if (!informacao) return undefined;

        const { origem, funcao, de_fora, declaracoes } = informacao;
        const faixa = new vscode.Range(document.positionAt(origem.inicio), document.positionAt(origem.fim));
        if (declaracoes.length) return new vscode.Hover(bloco_de_codigo(declaracoes.join("\n")), faixa);
        const funcoes = funcao ? [funcao] : de_fora ? await this.busca.descrever(document, de_fora, token) : [];
        return funcoes.length ? new vscode.Hover(funcoes.map(documentar_funcao), faixa) : undefined;
    }
}
