import * as path from "path";
import * as vscode from "vscode";
import { TextosLidos, chave, ler_pasta, ler_texto, ler_varios, listar_com_subpastas, listar_pasta } from "./arquivos";
import { analisar } from "./sintaxe/analisar";
import { Destino, achar_implementacoes } from "./sintaxe/definicao";
import { ArquivoDaPasta, ArquivoLigado, ligar_a_funcao } from "./sintaxe/funcao_nas_pastas";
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

export interface ArquivoLido extends ArquivoDaPasta {
    uri: vscode.Uri;
}

/* Os arquivos que podem chegar a um corpo: os da pasta dele e das que estão dentro dela */
export interface ArquivosDoCorpo {
    corpo: ArquivoLido;
    raiz: string;
    arquivos: ArquivoLido[];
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

    /* Os arquivos que usam a mesma função que o documento, sem ele. "corpos" são os arquivos em que está o corpo que vale
     * para ele: se for ele mesmo, só ele. Cancelada, nenhum. */
    async listar_ligados(
        documento: vscode.TextDocument,
        nome: string,
        corpos: vscode.Uri[],
        token: vscode.CancellationToken
    ): Promise<ArquivoLigado<ArquivoLido>[]> {
        if (!corpos.length) return [];
        // * Os corpos estão todos na mesma pasta
        const { arquivos, raiz } = await this.ler_arquivos_do_corpo(corpos[0], token);
        if (token.isCancellationRequested) return [];
        const dele = new Set(corpos.map(chave));
        return ligar_a_funcao(arquivos, raiz, nome).filter(
            (ligado) =>
                chave(ligado.arquivo.uri) !== chave(documento.uri) && ligado.corpos.some(({ uri }) => dele.has(chave(uri)))
        );
    }

    /* Só a pasta do corpo, se ela não está aberta no VS Code: é até onde o "achar" vai. Cancelada, faltam arquivos. */
    async ler_arquivos_do_corpo(corpo: vscode.Uri, token: vscode.CancellationToken): Promise<ArquivosDoCorpo> {
        const pasta = vscode.Uri.joinPath(corpo, "..");
        const aberta = vscode.workspace.getWorkspaceFolder(corpo);
        const uris = aberta ? await listar_com_subpastas(pasta, token) : await listar_pasta(pasta);
        // * O documento marcado à mão como LSP pode ter um nome que a lista não reconhece
        const na_mesma = (uri: vscode.Uri) => vscode.workspace.getWorkspaceFolder(uri)?.uri.path === aberta?.uri.path;
        const outros = uris
            .filter((uri) => chave(uri) !== chave(corpo) && na_mesma(uri))
            .sort((a, b) => (a.path < b.path ? -1 : 1));
        const lidos = new Map<vscode.Uri, string>();
        await ler_varios([corpo, ...outros], token, async (uri) => {
            const texto = await ler_texto(uri);
            if (texto !== undefined) lidos.set(uri, texto);
        });
        const arquivo = (uri: vscode.Uri): ArquivoLido => ({
            uri,
            nome: path.relative(pasta.fsPath, uri.fsPath),
            pasta: chave(vscode.Uri.joinPath(uri, "..")),
            texto: lidos.get(uri) ?? "",
        });
        const do_corpo = arquivo(corpo);
        return {
            corpo: do_corpo,
            raiz: chave(pasta),
            arquivos: [do_corpo, ...outros.filter((uri) => lidos.has(uri)).map(arquivo)],
        };
    }

    /* As funções que o "achar" encontraria para o documento, com o que o autocomplete mostra delas */
    async listar_funcoes(
        documento: vscode.TextDocument,
        ler: (uri: vscode.Uri, texto: string) => FuncaoConhecida[],
        token: vscode.CancellationToken
    ): Promise<FuncaoConhecida[]> {
        const daqui = path.dirname(documento.uri.fsPath);
        const tirar = (uri: vscode.Uri, texto: string) =>
            ler(uri, texto).map((funcao) => ({ ...funcao, arquivo: path.relative(daqui, uri.fsPath) }));
        const achadas = await this.ler_pastas(documento, tirar, () => false, token);
        const por_nome = new Map<string, FuncaoConhecida>();
        for (const funcao of achadas.flat()) {
            const valor = funcao.nome.toLowerCase();
            // * As pastas vêm da mais próxima para a mais distante
            if (!por_nome.has(valor)) por_nome.set(valor, funcao);
        }
        return [...por_nome.values()];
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
