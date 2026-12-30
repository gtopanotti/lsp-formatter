import * as vscode from "vscode";
import { BuscaDoCorpo } from "../busca_do_corpo";
import { analisar } from "../sintaxe/analisar";
import { achar_chamada } from "../sintaxe/chamada";
import { FuncaoConhecida, achar_funcao, escrever_assinatura } from "../sintaxe/funcoes";
import { Parametro } from "../sintaxe/nativas";
import { listar_ocorrencias } from "../sintaxe/ocorrencias";
import { localizar } from "../sintaxe/posicao";
import { ler_tokens } from "../sintaxe/tokens";
import { bloco_de_codigo, dizer_onde_esta, link_da_pagina } from "./documentacao";

/* Ajuda de parâmetros, ao digitar "(" ou "," e no Ctrl+Shift+Espaço, das nativas e das funções do arquivo ou de outro */
export class LSPSignatureHelpProvider implements vscode.SignatureHelpProvider {
    constructor(private readonly busca: BuscaDoCorpo) {}

    async provideSignatureHelp(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
        context: vscode.SignatureHelpContext
    ): Promise<vscode.SignatureHelp | undefined> {
        const texto = document.getText();
        const offset = document.offsetAt(position);
        const tokens = ler_tokens(texto);
        // * A vírgula e o parêntese do SQL não abrem a ajuda do ExecSqlEx; se já estiver aberta, continua
        const digitou = context.triggerKind === vscode.SignatureHelpTriggerKind.TriggerCharacter;
        if (digitou && !context.isRetrigger && localizar(tokens, offset).lugar !== "codigo") return undefined;

        const chamada = achar_chamada(tokens, offset);
        if (!chamada || chamada.declaracao) return undefined;
        const nome = chamada.funcao.valor;
        const daqui = achar_funcao(texto, listar_ocorrencias(analisar(texto)), nome);
        // * Só espera a leitura da pasta quando a função não é nativa nem está no arquivo
        const funcoes = daqui ? [daqui] : await this.busca.descrever(document, nome, token);
        const assinaturas = funcoes.filter((funcao) => funcao.parametros).map(descrever_assinatura);
        if (!assinaturas.length) return undefined;

        const ajuda = new vscode.SignatureHelp();
        ajuda.signatures = assinaturas;
        // * Com o corpo em mais de um arquivo, continua na que o usuário escolheu com as setas
        ajuda.activeSignature = Math.min(context.activeSignatureHelp?.activeSignature ?? 0, assinaturas.length - 1);
        ajuda.activeParameter = chamada.parametro;
        return ajuda;
    }
}

function descrever_assinatura(funcao: FuncaoConhecida): vscode.SignatureInformation {
    const escrita = escrever_assinatura(funcao);
    const assinatura = new vscode.SignatureInformation(escrita.texto);
    assinatura.parameters = (funcao.parametros ?? []).map((parametro, i) => {
        const { inicio, fim } = escrita.parametros[i];
        return new vscode.ParameterInformation([inicio, fim], explicar_direcao(parametro));
    });
    const { url, contrato, arquivo } = funcao;
    if (!url && !contrato && !arquivo) return assinatura;
    const documentacao = contrato ? bloco_de_codigo(contrato) : new vscode.MarkdownString();
    if (arquivo) documentacao.appendMarkdown("\n" + dizer_onde_esta(arquivo));
    if (url) documentacao.appendMarkdown(link_da_pagina(url));
    assinatura.documentation = documentacao;
    return assinatura;
}

function explicar_direcao({ direcao }: Parametro): string | undefined {
    if (direcao === "saida") return "Saída (End): a função grava nesta variável.";
    return direcao ? undefined : "A documentação não diz se é entrada ou saída.";
}
