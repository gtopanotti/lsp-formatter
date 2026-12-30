import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { Vizinho, avisar_outros_arquivos } from "../sintaxe/fora_do_arquivo";
import { Alvo, achar_alvo, renomear } from "../sintaxe/renomear";

/* F2: renomeia no próprio arquivo, com o ":variavel" do SQL. O motivo da recusa aparece ao lado do cursor. */
export class LSPRenameProvider implements vscode.RenameProvider {
    prepareRename(document: vscode.TextDocument, position: vscode.Position) {
        const alvo = achar_alvo(document.getText(), document.offsetAt(position));
        if ("recusa" in alvo) throw new Error(alvo.recusa);
        return { range: faixa(document, alvo.origem), placeholder: alvo.nome };
    }

    provideRenameEdits(document: vscode.TextDocument, position: vscode.Position, novo: string): vscode.WorkspaceEdit {
        const texto = document.getText();
        const renomeacao = renomear(texto, document.offsetAt(position), novo);
        if ("recusa" in renomeacao) throw new Error(renomeacao.recusa);

        const edicao = new vscode.WorkspaceEdit();
        for (const o of renomeacao.ocorrencias) edicao.replace(document.uri, faixa(document, o), renomeacao.novo);
        // * Só trocar maiúsculas não muda nada para os outros arquivos. A renomeação não espera a leitura da pasta.
        if (renomeacao.novo.toLowerCase() !== renomeacao.nome.toLowerCase()) avisar(document, texto, renomeacao);
        return edicao;
    }
}

function faixa(document: vscode.TextDocument, { inicio, fim }: { inicio: number; fim: number }): vscode.Range {
    return new vscode.Range(document.positionAt(inicio), document.positionAt(fim));
}

async function avisar(document: vscode.TextDocument, texto: string, alvo: Alvo) {
    const aviso = avisar_outros_arquivos(texto, alvo, await ler_vizinhos(document));
    if (aviso) vscode.window.showWarningMessage(aviso);
}

/* Os outros arquivos LSP da mesma pasta, com o que ainda não foi salvo nos que estão abertos */
async function ler_vizinhos(document: vscode.TextDocument): Promise<Vizinho[]> {
    if (document.uri.scheme !== "file") return [];
    const pasta = path.dirname(document.uri.fsPath);
    const abertos = new Map(vscode.workspace.textDocuments.map((d) => [d.uri.fsPath.toLowerCase(), d]));
    const ler = async (nome: string): Promise<Vizinho[]> => {
        const caminho = path.join(pasta, nome);
        const aberto = abertos.get(caminho.toLowerCase());
        if (aberto === document) return [];
        try {
            return [{ nome, texto: aberto ? aberto.getText() : await fs.promises.readFile(caminho, "utf8") }];
        } catch {
            return []; // * Apagado ou sem permissão: o aviso sai sem ele
        }
    };
    try {
        const nomes = (await fs.promises.readdir(pasta)).filter((nome) => /\.lspt?$/i.test(nome));
        return (await Promise.all(nomes.map(ler))).flat();
    } catch {
        return [];
    }
}
