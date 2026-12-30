import * as vscode from "vscode";
import { chave, e_arquivo_lsp, e_fonte_do_usuario, ler_do_disco, ler_varios, listar_pastas_abertas } from "./arquivos";
import { FuncaoImplementada, filtro_da_busca, listar_funcoes_implementadas } from "./sintaxe/funcoes_implementadas";

export interface FuncaoAchada extends FuncaoImplementada {
    uri: vscode.Uri;
}

interface Arquivo {
    uri: vscode.Uri;
    funcoes: FuncaoImplementada[];
    /* A data e o tamanho de quando foi lido, para só ler de novo o que mudou */
    data?: number;
    tamanho?: number;
}

/* As funções implementadas nos arquivos LSP das pastas abertas. Nada é lido nem escutado até a primeira busca. Depois
 * dela, os avisos do VS Code só marcam que algo mudou, e é a busca seguinte que põe o índice em dia. */
export class IndiceDeFuncoes implements vscode.Disposable {
    private arquivos = new Map<string, Arquivo>();
    private eventos?: vscode.Disposable[];

    /* Cada um sobe quando algo muda, e a busca anota até qual número está em dia. Se algo muda no meio dela, os
     * números não batem, e a seguinte confere de novo. */
    private lista = 1;
    private lista_em_dia = 0;
    private conteudo = 1;
    private conteudo_em_dia = 0;

    /* As funções que servem para o texto digitado; todas, se ele estiver vazio */
    async procurar(digitado: string, token: vscode.CancellationToken): Promise<FuncaoAchada[]> {
        await this.por_em_dia(token);
        if (token.isCancellationRequested) return [];

        const serve = filtro_da_busca(digitado);
        const achadas: FuncaoAchada[] = [];
        const juntar = (uri: vscode.Uri, funcoes: FuncaoImplementada[]) => {
            for (const funcao of funcoes) if (serve(funcao.nome)) achadas.push({ uri, ...funcao });
        };
        // * Do que está aberto vale o texto do editor, salvo ou não, mesmo fora das pastas
        const abertos = await listar_abertos();
        const enderecos = new Set(abertos.map(({ uri }) => chave(uri)));
        for (const [endereco, { uri, funcoes }] of this.arquivos) if (!enderecos.has(endereco)) juntar(uri, funcoes);
        for (const documento of abertos) juntar(documento.uri, listar_funcoes_implementadas(documento.getText()));
        return achadas;
    }

    /* Cancelada no meio, a busca seguinte continua de onde esta parou */
    private async por_em_dia(token: vscode.CancellationToken) {
        this.eventos ??= this.escutar();

        const { lista, conteudo } = this;
        if (this.lista_em_dia !== lista) {
            const uris = await listar_pastas_abertas(token);
            if (token.isCancellationRequested) return;
            const antes = this.arquivos;
            this.arquivos = new Map(
                uris.map((uri) => [chave(uri), antes.get(chave(uri)) ?? { uri, funcoes: [] }])
            );
            this.lista_em_dia = lista;
        }
        if (this.conteudo_em_dia !== conteudo) {
            await ler_varios(this.arquivos.values(), token, conferir);
            if (!token.isCancellationRequested) this.conteudo_em_dia = conteudo;
        }
    }

    private escutar(): vscode.Disposable[] {
        const mudou = () => {
            this.conteudo++;
        };
        const mudou_a_lista = () => {
            this.lista++;
            this.conteudo++;
        };
        const { workspace } = vscode;
        // * Tudo, e não só os arquivos LSP: de uma pasta renomeada ou trocada por outra, só vem o aviso da pasta
        const disco = workspace.createFileSystemWatcher("**");
        return [
            disco,
            // * Apagado e criado de novo em seguida, o arquivo vem como alterado; se uma busca o listou enquanto faltava, ele
            // * não está no índice
            disco.onDidChange((uri) => (e_arquivo_lsp(uri) && !this.arquivos.has(chave(uri)) ? mudou_a_lista() : mudou())),
            disco.onDidDelete(mudou),
            disco.onDidCreate(async (uri) => {
                if (e_arquivo_lsp(uri) || (await e_pasta(uri))) mudou_a_lista();
            }),
            // * O salvo pelo VS Code numa pasta de "files.watcherExclude" não gera aviso do disco
            workspace.onDidCloseTextDocument(mudou),
            workspace.onDidChangeWorkspaceFolders(mudou_a_lista),
            workspace.onDidChangeConfiguration((mudanca) => {
                if (["files.exclude", "search.exclude"].some((nome) => mudanca.affectsConfiguration(nome)))
                    mudou_a_lista();
            }),
        ];
    }

    dispose() {
        this.eventos?.forEach((evento) => evento.dispose());
    }
}

/* Os documentos LSP abertos, menos os de arquivo que foi apagado e não tem nada por salvar. O VS Code mantém na memória,
 * por alguns minutos e sem mostrar, o documento que uma extensão abriu. */
async function listar_abertos(): Promise<vscode.TextDocument[]> {
    const abertos = vscode.workspace.textDocuments.filter(e_fonte_do_usuario);
    const valem = await Promise.all(abertos.map((d) => d.isUntitled || d.isDirty || existe(d.uri)));
    return abertos.filter((_, i) => valem[i]);
}

/* Lê o arquivo de novo, se ele mudou */
async function conferir(arquivo: Arquivo) {
    try {
        const { mtime, size } = await vscode.workspace.fs.stat(arquivo.uri);
        if (arquivo.data === mtime && arquivo.tamanho === size) return;
        arquivo.funcoes = listar_funcoes_implementadas(await ler_do_disco(arquivo.uri)).map(soltar_do_texto);
        arquivo.data = mtime;
        arquivo.tamanho = size;
    } catch {
        // * Apagado, ou preso por outro programa: na próxima mudança, tenta de novo
        arquivo.funcoes = [];
        arquivo.data = undefined;
    }
}

/* Um pedaço de texto cortado com slice mantém o texto inteiro na memória; a cópia, não */
function soltar_do_texto(funcao: FuncaoImplementada): FuncaoImplementada {
    return { ...funcao, nome: Buffer.from(funcao.nome).toString() };
}

async function existe(uri: vscode.Uri): Promise<boolean> {
    return (await ler_tipo(uri)) !== undefined;
}

async function e_pasta(uri: vscode.Uri): Promise<boolean> {
    const tipo = await ler_tipo(uri);
    return tipo !== undefined && (tipo & vscode.FileType.Directory) !== 0;
}

async function ler_tipo(uri: vscode.Uri): Promise<vscode.FileType | undefined> {
    try {
        return (await vscode.workspace.fs.stat(uri)).type;
    } catch {
        return undefined;
    }
}
