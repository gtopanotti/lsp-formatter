/* Leitura de outros arquivos LSP, para o que olha além do documento aberto. Nada aqui usa openTextDocument: é lento
 * e faria o LSPDiagnostics publicar avisos de arquivos que o usuário não abriu. */
import * as vscode from "vscode";
import { decodificar } from "./decodificar";

/* As duas linguagens do package.json. A "lsp-pacote" é a mesma LSP, nos fontes dos pacotes que o ERP exporta. Eles são
 * sempre Windows-1252, e a linguagem à parte é o que faz o VS Code abri-los assim sem adivinhar pelo conteúdo. */
export const LINGUAGENS = ["lsp", "lsp-pacote"];

const EXTENSAO = /\.lspt?$/i;
/* Os fontes dos pacotes. São os "filenamePatterns" da "lsp-pacote" no package.json: mudou aqui, mudar lá. */
const DE_PACOTE = [
    /\.lsp\/rule\.txt$/i,
    /\/formul[^/]*rios sgi\/(.+\/)?rule\.txt$/i,
    /\/web services\/interno\/(.+\/)?rule\.txt$/i,
    /\/impexp\/(.+\/)?(exp|imp)proc[^/]*\.txt$/i,
];

/* Para o findFiles, que diferencia maiúsculas. Só o nome do arquivo: a pasta aberta pode já estar dentro do pacote, e
 * o caminho inteiro é conferido depois. */
const PADRAO = `**/{${["*.lsp", "*.lspt", "rule.txt", "expproc*.txt", "impproc*.txt"].map(sem_maiusculas).join(",")}}`;

/* Quantos arquivos são lidos ao mesmo tempo */
const LEITURAS = 16;

export function e_arquivo_lsp(uri: vscode.Uri): boolean {
    return EXTENSAO.test(uri.path) || DE_PACOTE.some((padrao) => padrao.test(uri.path));
}

export function e_lsp({ languageId }: vscode.TextDocument): boolean {
    return LINGUAGENS.includes(languageId);
}

/* Para comparar endereços: só no Linux "Regra.lsp" e "regra.lsp" são dois arquivos */
export function chave(uri: vscode.Uri): string {
    const endereco = uri.toString();
    return process.platform === "linux" ? endereco : endereco.toLowerCase();
}

/* Documento LSP em que se pode escrever, com ou sem arquivo. Fica de fora a versão antiga que o Git mostra na
 * comparação: repetiria os avisos e as funções do arquivo. */
export function e_fonte_do_usuario(documento: vscode.TextDocument): boolean {
    if (!e_lsp(documento)) return false;
    const { uri } = documento;
    return uri.scheme === "untitled" || vscode.workspace.fs.isWritableFileSystem(uri.scheme) === true;
}

/* Os arquivos LSP das pastas abertas no VS Code, com as subpastas, menos os que o usuário excluiu em "files.exclude"
 * e "search.exclude". Cancelado, devolve uma lista incompleta. */
export async function listar_pastas_abertas(token: vscode.CancellationToken): Promise<vscode.Uri[]> {
    const listar = async (pasta: vscode.WorkspaceFolder) => {
        const padrao = new vscode.RelativePattern(pasta, PADRAO);
        try {
            const achados = await vscode.workspace.findFiles(padrao, excluidos_da_busca(pasta), undefined, token);
            return achados.filter(e_arquivo_lsp);
        } catch {
            return []; // * Pasta que não responde (ex.: de rede) não impede a busca nas outras
        }
    };
    return (await Promise.all((vscode.workspace.workspaceFolders ?? []).map(listar))).flat();
}

/* Os arquivos LSP da pasta e das que estão dentro dela. Vão também os que o usuário excluiu da busca: o F12 chega a eles.
 * Cancelado ou com a pasta sem responder, devolve uma lista incompleta. */
export async function listar_com_subpastas(pasta: vscode.Uri, token: vscode.CancellationToken): Promise<vscode.Uri[]> {
    try {
        const achados = await vscode.workspace.findFiles(new vscode.RelativePattern(pasta, PADRAO), null, undefined, token);
        return achados.filter(e_arquivo_lsp);
    } catch {
        return [];
    }
}

/* "*.lsp" vira "*.[lL][sS][pP]" */
function sem_maiusculas(nome: string): string {
    return nome.replace(/[a-z]/g, (letra) => `[${letra}${letra.toUpperCase()}]`);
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
        // * O pacote de uma regra é uma pasta "SARG170.LSP"
        const arquivos = nomes.filter(([, tipo]) => !(tipo & vscode.FileType.Directory));
        return arquivos.map(([nome]) => vscode.Uri.joinPath(pasta, nome)).filter(e_arquivo_lsp);
    } catch {
        return [];
    }
}

/* O texto que está no disco. Dá erro se o arquivo não puder ser lido. */
export async function ler_do_disco(uri: vscode.Uri): Promise<string> {
    return decodificar(await vscode.workspace.fs.readFile(uri));
}

/* Textos já lidos do disco, pela chave do arquivo */
export type TextosLidos = Map<string, string>;

/* O texto como o usuário o vê: com o que ainda não foi salvo, se estiver aberto. Undefined se não puder ser lido.
 * O que estiver em "lidos" não é lido do disco de novo, e o que for lido entra lá. */
export async function ler_texto(uri: vscode.Uri, lidos?: TextosLidos): Promise<string | undefined> {
    const procurada = chave(uri);
    const aberto = vscode.workspace.textDocuments.find((documento) => chave(documento.uri) === procurada);
    if (aberto) return aberto.getText();
    try {
        const texto = lidos?.get(procurada) ?? (await ler_do_disco(uri));
        lidos?.set(procurada, texto);
        return texto;
    } catch {
        return undefined; // * Apagado ou sem permissão
    }
}

/* O que "tirar" devolve do texto de cada arquivo LSP que está direto na pasta, na ordem dela. Fica de fora o arquivo
 * "menos" e aquele de que não se tira nada. Cancelado, devolve uma lista incompleta. */
export async function ler_pasta<T>(
    pasta: vscode.Uri,
    menos: vscode.Uri,
    tirar: (uri: vscode.Uri, texto: string) => T | undefined,
    token?: vscode.CancellationToken,
    lidos?: TextosLidos
): Promise<T[]> {
    const arquivos = (await listar_pasta(pasta)).filter((uri) => chave(uri) !== chave(menos));
    const tirados = new Map<vscode.Uri, T>();
    await ler_varios(arquivos, token, async (uri) => {
        const texto = await ler_texto(uri, lidos);
        const tirado = texto === undefined ? undefined : tirar(uri, texto);
        if (tirado !== undefined) tirados.set(uri, tirado);
    });
    return arquivos.flatMap((uri) => (tirados.has(uri) ? [tirados.get(uri)!] : []));
}

/* Faz a leitura de cada item, poucas ao mesmo tempo. Cancelado, não começa as que faltam. */
export async function ler_varios<T>(
    itens: Iterable<T>,
    token: vscode.CancellationToken | undefined,
    ler: (item: T) => Promise<void>
): Promise<void> {
    const fila = itens[Symbol.iterator]();
    const trabalhar = async () => {
        while (!token?.isCancellationRequested) {
            const proximo = fila.next();
            if (proximo.done) return;
            await ler(proximo.value);
        }
    };
    await Promise.all(Array.from({ length: LEITURAS }, trabalhar));
}
