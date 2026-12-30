import * as vscode from "vscode";
import { FuncaoConhecida, escrever_assinatura, escrever_parametro } from "../sintaxe/funcoes";
import { Parametro } from "../sintaxe/nativas";

/* Acima disso, a assinatura fica com um parâmetro por linha */
const LARGURA_MAXIMA = 90;

export function bloco_de_codigo(codigo: string): vscode.MarkdownString {
    return new vscode.MarkdownString().appendCodeblock(codigo, "lsp");
}

/* Assinatura, com o comentário de contrato, e o que se sabe dos parâmetros */
export function documentar_funcao(funcao: FuncaoConhecida): vscode.MarkdownString {
    let assinatura = escrever_assinatura(funcao).texto;
    if (assinatura.length > LARGURA_MAXIMA)
        assinatura = `${funcao.nome}(\n    ${funcao.parametros?.map(escrever_parametro).join(",\n    ")}\n)`;
    const documento = bloco_de_codigo([funcao.contrato, assinatura].filter(Boolean).join("\n"));
    return documento.appendMarkdown("\n" + observacoes(funcao).join("\n\n"));
}

export function link_da_pagina(url: string): string {
    return `[Documentação da Senior](${url})`;
}

export function dizer_onde_esta(arquivo: string): string {
    return `Implementada em \`${arquivo}\`.`;
}

/* Direção dos parâmetros, arquivo em que a função está e link da documentação */
export function observacoes({ nativa, parametros, url, arquivo }: FuncaoConhecida): string[] {
    const nomes = (lista: Parametro[]) => lista.map((p) => `\`${p.nome}\``).join(", ");
    const linhas: string[] = [];
    const saidas = parametros?.filter((p) => p.direcao === "saida") ?? [];
    const sem_direcao = parametros?.filter((p) => !p.direcao) ?? [];
    if (saidas.length) linhas.push(`Saída (\`End\`): ${nomes(saidas)}`);
    if (sem_direcao.length) linhas.push(`A documentação não diz se é entrada ou saída: ${nomes(sem_direcao)}`);
    if (parametros?.length && !saidas.length && !sem_direcao.length) linhas.push("Só parâmetros de entrada.");

    if (arquivo) linhas.push(dizer_onde_esta(arquivo));
    if (!nativa) return linhas;
    if (!parametros) linhas.push("Função nativa. A extensão não tem a assinatura dela.");
    linhas.push(url ? link_da_pagina(url) : "A extensão não tem o endereço da documentação desta função.");
    return linhas;
}
