import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { achar_chamada } from "../sintaxe/chamada";
import { achar_funcao, escrever_assinatura } from "../sintaxe/funcoes";
import { Parametro } from "../sintaxe/nativas";
import { listar_ocorrencias } from "../sintaxe/ocorrencias";
import { localizar } from "../sintaxe/posicao";
import { ler_tokens } from "../sintaxe/tokens";
import { bloco_de_codigo, link_da_pagina } from "./documentacao";

/* Ajuda de parâmetros, ao digitar "(" ou "," e no Ctrl+Shift+Espaço, das nativas e das funções do arquivo */
export class LSPSignatureHelpProvider implements vscode.SignatureHelpProvider {
    provideSignatureHelp(
        document: vscode.TextDocument,
        position: vscode.Position,
        _token: vscode.CancellationToken,
        context: vscode.SignatureHelpContext
    ): vscode.SignatureHelp | undefined {
        const texto = document.getText();
        const offset = document.offsetAt(position);
        const tokens = ler_tokens(texto);
        // * A vírgula e o parêntese do SQL não abrem a ajuda do ExecSqlEx; se já estiver aberta, continua
        const digitou = context.triggerKind === vscode.SignatureHelpTriggerKind.TriggerCharacter;
        if (digitou && !context.isRetrigger && localizar(tokens, offset).lugar !== "codigo") return undefined;

        const chamada = achar_chamada(tokens, offset);
        if (!chamada || chamada.declaracao) return undefined;
        const funcao = achar_funcao(texto, listar_ocorrencias(analisar(texto)), chamada.funcao.valor);
        if (!funcao?.parametros) return undefined;

        const escrita = escrever_assinatura(funcao);
        const assinatura = new vscode.SignatureInformation(escrita.texto);
        assinatura.parameters = funcao.parametros.map((parametro, i) => {
            const { inicio, fim } = escrita.parametros[i];
            return new vscode.ParameterInformation([inicio, fim], explicar_direcao(parametro));
        });
        if (funcao.url) assinatura.documentation = new vscode.MarkdownString(link_da_pagina(funcao.url));
        else if (funcao.contrato) assinatura.documentation = bloco_de_codigo(funcao.contrato);

        const ajuda = new vscode.SignatureHelp();
        ajuda.signatures = [assinatura];
        ajuda.activeSignature = 0;
        ajuda.activeParameter = chamada.parametro;
        return ajuda;
    }
}

function explicar_direcao({ direcao }: Parametro): string | undefined {
    if (direcao === "saida") return "Saída (End): a função grava nesta variável.";
    return direcao ? undefined : "A documentação não diz se é entrada ou saída.";
}
