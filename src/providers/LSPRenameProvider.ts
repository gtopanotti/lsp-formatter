import * as path from "path";
import * as vscode from "vscode";
import { ler_pasta } from "../arquivos";
import { ArquivoLido, BuscaDoCorpo } from "../busca_do_corpo";
import { Vizinho, avisar_outros_arquivos, avisar_outros_corpos, listar } from "../sintaxe/fora_do_arquivo";
import { renomear_nas_pastas } from "../sintaxe/funcao_nas_pastas";
import { Trecho } from "../sintaxe/ocorrencias";
import { Alvo, achar_alvo, renomear } from "../sintaxe/renomear";
import { conversor_de_faixas } from "./faixas";

/* A função a renomear e o arquivo que tem o corpo dela */
interface FuncaoComCorpo {
    origem: Trecho;
    nome: string;
    corpo: vscode.Uri;
}

/* F2: renomeia no próprio arquivo, com o ":variavel" do SQL. A função muda também nos outros arquivos que a usam. O
 * motivo da recusa aparece ao lado do cursor. */
export class LSPRenameProvider implements vscode.RenameProvider {
    constructor(private readonly busca: BuscaDoCorpo) {}

    async prepareRename(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken) {
        const texto = document.getText();
        const { origem, nome } = await this.escolher(document, texto, document.offsetAt(position), token);
        return { range: conversor_de_faixas(texto)(origem), placeholder: nome };
    }

    async provideRenameEdits(
        document: vscode.TextDocument,
        position: vscode.Position,
        novo: string,
        token: vscode.CancellationToken
    ): Promise<vscode.WorkspaceEdit> {
        const texto = document.getText();
        const offset = document.offsetAt(position);
        const escolhido = await this.escolher(document, texto, offset, token);
        if ("corpo" in escolhido) return this.renomear_funcao(document, escolhido, novo, token);

        const renomeacao = renomear(texto, offset, novo);
        if ("recusa" in renomeacao) throw new Error(renomeacao.recusa);
        const edicao = new vscode.WorkspaceEdit();
        const faixa = conversor_de_faixas(texto);
        for (const o of renomeacao.ocorrencias) edicao.replace(document.uri, faixa(o), renomeacao.novo);
        // * Só trocar maiúsculas não muda nada para os outros arquivos. A renomeação não espera a leitura da pasta.
        if (renomeacao.novo.toLowerCase() !== renomeacao.nome.toLowerCase()) avisar(document, texto, renomeacao);
        return edicao;
    }

    /* O que está no offset, ou o erro que diz por que não dá para renomear */
    private async escolher(
        document: vscode.TextDocument,
        texto: string,
        offset: number,
        token: vscode.CancellationToken
    ): Promise<Alvo | FuncaoComCorpo> {
        const alvo = achar_alvo(texto, offset);
        if (!("recusa" in alvo)) return alvo.especie === "funcao" ? { ...alvo, corpo: document.uri } : alvo;
        if (!alvo.sem_corpo) throw new Error(alvo.recusa);

        const { nome, ...origem } = alvo.sem_corpo;
        const corpos = await this.busca.achar(document, nome.toLowerCase(), token);
        if (!corpos.length) throw new Error(alvo.recusa);
        if (corpos.length === 1) return { origem, nome, corpo: corpos[0].uri };
        const nomes = corpos.map(({ uri }) => ({ nome: path.basename(uri.fsPath) }));
        throw new Error(`"${nome}" tem corpo em mais de um arquivo da mesma pasta (${listar(nomes)}): renomeie a partir deles`);
    }

    private async renomear_funcao(
        document: vscode.TextDocument,
        { nome, corpo: uri }: FuncaoComCorpo,
        digitado: string,
        token: vscode.CancellationToken
    ): Promise<vscode.WorkspaceEdit> {
        const { arquivos, corpo, raiz } = await this.busca.ler_arquivos_do_corpo(uri, token);
        // * Com a lista pela metade, algum arquivo ficaria chamando o nome antigo
        if (token.isCancellationRequested) throw new vscode.CancellationError();
        const renomeacao = renomear_nas_pastas(arquivos, raiz, corpo, nome, digitado);
        if ("recusa" in renomeacao) throw new Error(renomeacao.recusa);

        const edicao = new vscode.WorkspaceEdit();
        const { mudam, novo, em_duvida } = renomeacao;
        for (const { arquivo, ocorrencias } of mudam) {
            if (arquivo.uri.toString() !== document.uri.toString()) await conferir_codificacao(arquivo);
            const faixa = conversor_de_faixas(arquivo.texto);
            for (const o of ocorrencias) edicao.replace(arquivo.uri, faixa(o), novo);
        }

        const outros = mudam.map(({ arquivo }) => arquivo).filter((a) => a.uri.toString() !== document.uri.toString());
        if (em_duvida.usam.length && novo.toLowerCase() !== nome.toLowerCase())
            vscode.window.showWarningMessage(avisar_outros_corpos(nome, em_duvida.usam, em_duvida.outros_corpos));
        else if (outros.length) vscode.window.showInformationMessage(`"${nome}" muda também em: ${listar(outros)}.`);
        return edicao;
    }
}

/* O VS Code abre o arquivo que vai mudar e, por padrão, o salva em seguida. Se ele o lê na codificação errada, os acentos
 * se perderiam no disco sem ninguém ver. */
async function conferir_codificacao({ uri, nome, texto }: ArquivoLido) {
    const sem_quebras = (t: string) => t.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
    const documento = await vscode.workspace.openTextDocument(uri);
    const aberto = documento.getText();
    if (aberto.includes("\uFFFD") || sem_quebras(aberto) !== sem_quebras(texto))
        throw new Error(
            `O VS Code abre "${nome}" na codificação errada, e os acentos dele se perderiam: abra-o, use "Reabrir com ` +
                "Codificação\" e renomeie de novo"
        );
}

async function avisar(document: vscode.TextDocument, texto: string, alvo: Alvo) {
    const aviso = avisar_outros_arquivos(texto, alvo, await ler_vizinhos(document));
    if (aviso) vscode.window.showWarningMessage(aviso);
}

/* Os outros arquivos LSP da mesma pasta, com o que ainda não foi salvo nos que estão abertos */
async function ler_vizinhos({ uri }: vscode.TextDocument): Promise<Vizinho[]> {
    if (uri.scheme !== "file") return [];
    return ler_pasta(vscode.Uri.joinPath(uri, ".."), uri, (arquivo, texto) => ({
        nome: path.basename(arquivo.fsPath),
        texto,
    }));
}
