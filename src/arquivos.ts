/* Leitura de outros arquivos LSP, para o que olha além do documento aberto. Nada aqui usa openTextDocument: é lento
 * e faria o LSPDiagnostics publicar avisos de arquivos que o usuário não abriu. */
import * as vscode from "vscode";
import { decodificar } from "./decodificar";

const EXTENSAO = /\.lspt?$/i;
/* A mesma coisa para o findFiles, que diferencia maiúsculas */
const PADRAO = "**/*.{[lL][sS][pP],[lL][sS][pP][tT]}";

/* Quantos arquivos são lidos ao mesmo tempo */
const LEITURAS = 16;

export function e_arquivo_lsp(uri: vscode.Uri): boolean {
    return EXTENSAO.test(uri.path);
}

/* Para comparar endereços: só no Linux "Regra.lsp" e "regra.lsp" são dois arquivos */
export function chave(uri: vscode.Uri): string {
    const endereco = uri.toString();
    return process.platform === "linux" ? endereco : endereco.toLowerCase();
}

/* Documento LSP em que se pode escrever, com ou sem arquivo. Fica de fora a versão antiga que o Git mostra na
 * comparação: repetiria os avisos e as funções do arquivo. */
export function e_fonte_do_usuario({ languageId, uri }: vscode.TextDocument): boolean {
    if (languageId !== "lsp") return false;
    return uri.scheme === "untitled" || vscode.workspace.fs.isWritableFileSystem(uri.scheme) === true;
}

/* Os arquivos LSP das pastas abertas no VS Code, com as subpastas, menos os que o usuário excluiu em "files.exclude"
 * e "search.exclude". Cancelado, devolve uma lista incompleta. */
export async function listar_pastas_abertas(token: vscode.CancellationToken): Promise<vscode.Uri[]> {
    const listar = async (pasta: vscode.WorkspaceFolder) => {
        const padrao = new vscode.RelativePattern(pasta, PADRAO);
        try {
            return await vscode.workspace.findFiles(padrao, excluidos_da_busca(pasta), undefined, token);
        } catch {
            return []; // * Pasta que não responde (ex.: de rede) não impede a busca nas outras
        }
    };
    return (await Promise.all((vscode.workspace.workspaceFolders ?? []).map(listar))).flat();
}

/* O findFiles já respeita o "files.exclude", mas não o "search.exclude". Fica de fora o que depende de outro arquivo
 * existir ({ "when": ... }), que não cabe num padrão. */
function excluidos_da_busca(pasta: vscode.WorkspaceFolder): string | undefined {
    const excluidos = vscode.workspace.getConfiguration("search", pasta.uri).get<Record<string, unknown>>("exclude", {});
    const padroes = Object.keys(excluidos).filter((padrao) => excluidos[padrao] === true);
    return padroes.length ? `{${padroes.join(",")}}` : undefined;
}

/* Os arquivos LSP que estão direto na pasta, sem as subpastas; nenhum, se ela não puder ser lida */
export async function listar_pasta(pasta: vscode.Uri): Promise<vscode.Uri[]> {
    try {
        const nomes = await vscode.workspace.fs.readDirectory(pasta);
        return nomes.map(([nome]) => vscode.Uri.joinPath(pasta, nome)).filter(e_arquivo_lsp);
    } catch {
        return [];
    }
}

/* O texto que está no disco. Dá erro se o arquivo não puder ser lido. */
export async function ler_do_disco(uri: vscode.Uri): Promise<string> {
    return decodificar(await vscode.workspace.fs.readFile(uri));
}

/* O texto como o usuário o vê: com o que ainda não foi salvo, se estiver aberto. Undefined se não puder ser lido. */
export async function ler_texto(uri: vscode.Uri): Promise<string | undefined> {
    const procurada = chave(uri);
    const aberto = vscode.workspace.textDocuments.find((documento) => chave(documento.uri) === procurada);
    if (aberto) return aberto.getText();
    try {
        return await ler_do_disco(uri);
    } catch {
        return undefined; // * Apagado ou sem permissão
    }
}

/* Faz a leitura de cada item, poucas ao mesmo tempo. Cancelado, não começa as que faltam. */
export async function ler_varios<T>(
    itens: Iterable<T>,
    token: vscode.CancellationToken,
    ler: (item: T) => Promise<void>
): Promise<void> {
    const fila = itens[Symbol.iterator]();
    const trabalhar = async () => {
        while (!token.isCancellationRequested) {
            const proximo = fila.next();
            if (proximo.done) return;
            await ler(proximo.value);
        }
    };
    await Promise.all(Array.from({ length: LEITURAS }, trabalhar));
}
