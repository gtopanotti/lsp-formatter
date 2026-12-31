import * as path from "path";
import * as vscode from "vscode";
import { TextosLidos, chave, ler_pasta } from "./arquivos";
import { analisar } from "./sintaxe/analisar";
import { Destino, achar_implementacoes } from "./sintaxe/definicao";
import { FuncaoConhecida, achar_funcao } from "./sintaxe/funcoes";
import { quais_estao_implementadas } from "./sintaxe/funcoes_implementadas";
import { listar_ocorrencias } from "./sintaxe/ocorrencias";

/* Um arquivo que tem o corpo da função procurada */
export interface ArquivoComCorpo {
    uri: vscode.Uri;
    texto: string;
    /* Mais de um, se o arquivo a implementa mais de uma vez */
    destinos: Destino[];
}

/* A busca que passa disto é de pasta lenta (de rede), e o que ela leu serve para as próximas. No disco, centenas de
 * arquivos levam uns 20 ms, e nada fica guardado: vale sempre o que está no arquivo. */
const DEMORADA_MS = 500;
const VALIDADE_MS = 30_000;

/* Procura o corpo da função que o documento só chama ou declara, nos arquivos LSP das pastas mais próximas */
export class BuscaDoCorpo implements vscode.Disposable {
    private lidos: TextosLidos = new Map();
    private validade?: NodeJS.Timeout;
    private readonly ao_salvar = vscode.workspace.onDidSaveTextDocument(({ uri }) => this.lidos.delete(chave(uri)));

    /* Os corpos da função (nome em minúsculas) que estão na pasta do documento ou, sem nenhum nela, na primeira pasta
     * acima que tiver algum. A que só está em pasta de outra tela não é achada, de propósito: com as regras de vários
     * clientes na mesma pasta aberta, poderia ser a de outro. Cancelada, não devolve nada. */
    async achar(documento: vscode.TextDocument, nome: string, token: vscode.CancellationToken): Promise<ArquivoComCorpo[]> {
        const tirar = (uri: vscode.Uri, texto: string): ArquivoComCorpo | undefined => {
            const destinos = achar_implementacoes(texto, nome);
            return destinos.length ? { uri, texto, destinos } : undefined;
        };
        return this.ler_pastas(documento, tirar, (achados) => achados.length > 0, token);
    }

    /* Das funções procuradas (em minúsculas), as que o "achar" encontraria. Lê cada arquivo uma vez só para todas. */
    async quais_existem(
        documento: vscode.TextDocument,
        procuradas: ReadonlySet<string>,
        token: vscode.CancellationToken
    ): Promise<Set<string>> {
        const existem = new Set<string>();
        const tirar = (_: vscode.Uri, texto: string) => {
            quais_estao_implementadas(texto, procuradas).forEach((nome) => existem.add(nome));
            return undefined;
        };
        await this.ler_pastas(documento, tirar, () => existem.size === procuradas.size, token);
        return existem;
    }

    /* O que "tirar" devolve de cada arquivo, da pasta do documento para as de cima, até bastar. Cancelada, nada. */
    private async ler_pastas<T>(
        documento: vscode.TextDocument,
        tirar: (uri: vscode.Uri, texto: string) => T | undefined,
        basta: (achados: T[]) => boolean,
        token: vscode.CancellationToken
    ): Promise<T[]> {
        const inicio = Date.now();
        const lidos = new Map(this.lidos);
        const achados: T[] = [];
        for (const pasta of listar_pastas_da_busca(documento)) {
            achados.push(...(await ler_pasta(pasta, documento.uri, tirar, token, lidos)));
            if (basta(achados) || token.isCancellationRequested) break;
        }
        if (Date.now() - inicio > DEMORADA_MS) this.guardar(lidos);
        return token.isCancellationRequested ? [] : achados;
    }

    /* As mesmas funções, com o que o hover e a ajuda de parâmetros mostram delas */
    async descrever(documento: vscode.TextDocument, nome: string, token: vscode.CancellationToken): Promise<FuncaoConhecida[]> {
        const achados = await this.achar(documento, nome, token);
        const daqui = path.dirname(documento.uri.fsPath);
        return achados.flatMap(({ uri, texto }) => {
            const funcao = achar_funcao(texto, listar_ocorrencias(analisar(texto)), nome);
            return funcao ? [{ ...funcao, arquivo: path.relative(daqui, uri.fsPath) }] : [];
        });
    }

    /* Tudo é esquecido junto, contando da primeira busca demorada: nenhum texto passa da validade */
    private guardar(lidos: TextosLidos) {
        this.lidos = lidos;
        this.validade ??= setTimeout(() => {
            this.lidos = new Map();
            this.validade = undefined;
        }, VALIDADE_MS);
    }

    dispose() {
        this.ao_salvar.dispose();
        clearTimeout(this.validade);
    }
}

/* A pasta do documento e as de cima, até a que está aberta no VS Code. O que está fora das pastas abertas fica só com
 * a dele, e o que ainda não foi salvo, com nenhuma. */
function listar_pastas_da_busca({ uri, isUntitled }: vscode.TextDocument): vscode.Uri[] {
    if (isUntitled) return [];
    let pasta = vscode.Uri.joinPath(uri, "..");
    const pastas = [pasta];
    const aberta = vscode.workspace.getWorkspaceFolder(uri);
    // * O documento está dentro da pasta aberta: o caminho dela é o começo do dele
    while (aberta && pasta.path.length > aberta.uri.path.length) {
        pasta = vscode.Uri.joinPath(pasta, "..");
        pastas.push(pasta);
    }
    return pastas;
}
