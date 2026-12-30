import * as vscode from "vscode";
import { analisar } from "../sintaxe/analisar";
import { Problema, listar_problemas } from "../sintaxe/problemas";
import { RegrasLigadas } from "../sintaxe/regras";

/* Pausa na digitação até conferir de novo: a linha pela metade quase sempre tem erro */
const ATRASO_MS = 500;

/* Sublinha os problemas dos documentos LSP abertos, que aparecem também no painel Problemas */
export class LSPDiagnostics implements vscode.Disposable {
    private readonly colecao = vscode.languages.createDiagnosticCollection("lsp");
    /* Documento alterado que ainda vai ser conferido, pela URI */
    private readonly pendentes = new Map<string, NodeJS.Timeout>();
    private readonly eventos: vscode.Disposable[];

    constructor() {
        const { workspace } = vscode;
        this.eventos = [
            workspace.onDidOpenTextDocument((documento) => this.atualizar(documento)),
            workspace.onDidChangeTextDocument((mudanca) => {
                if (mudanca.contentChanges.length) this.agendar(mudanca.document);
            }),
            // * Trocar a linguagem do documento também passa por aqui: o VS Code o fecha e abre de novo
            workspace.onDidCloseTextDocument((documento) => {
                this.cancelar(documento);
                this.colecao.delete(documento.uri);
            }),
            workspace.onDidChangeConfiguration((mudanca) => {
                if (mudanca.affectsConfiguration("lsp.avisos")) this.atualizar_abertos();
            }),
        ];
        // * O que já estava aberto quando a extensão ativou
        this.atualizar_abertos();
    }

    private atualizar_abertos() {
        vscode.workspace.textDocuments.forEach((documento) => this.atualizar(documento));
    }

    /* Confere o documento agora e devolve o que ficou sublinhado */
    atualizar(documento: vscode.TextDocument): Problema[] {
        this.cancelar(documento);
        if (!confere(documento)) return [];

        const texto = documento.getText();
        const ligadas = vscode.workspace.getConfiguration("lsp", documento).get<RegrasLigadas>("avisos");
        const problemas = listar_problemas(texto, analisar(texto), ligadas);
        this.colecao.set(
            documento.uri,
            problemas.map((p) => {
                const faixa = new vscode.Range(documento.positionAt(p.inicio), documento.positionAt(p.fim));
                const { Information, Warning } = vscode.DiagnosticSeverity;
                const aviso = new vscode.Diagnostic(faixa, p.mensagem, p.sugestao ? Information : Warning);
                aviso.source = "LSP";
                aviso.code = p.codigo;
                return aviso;
            })
        );
        return problemas;
    }

    /* Cada mudança cancela a espera da anterior: só se confere o texto em que a digitação parou */
    private agendar(documento: vscode.TextDocument) {
        this.cancelar(documento);
        if (!confere(documento)) return;
        this.pendentes.set(
            documento.uri.toString(),
            setTimeout(() => this.atualizar(documento), ATRASO_MS)
        );
    }

    private cancelar(documento: vscode.TextDocument) {
        const uri = documento.uri.toString();
        clearTimeout(this.pendentes.get(uri));
        this.pendentes.delete(uri);
    }

    dispose() {
        this.pendentes.forEach((espera) => clearTimeout(espera));
        this.pendentes.clear();
        this.eventos.forEach((evento) => evento.dispose());
        this.colecao.dispose();
    }
}

/* Fica de fora a versão antiga que o Git mostra na comparação: é só leitura, e o aviso dela iria para
 * o painel Problemas junto com o do arquivo */
function confere({ languageId, uri }: vscode.TextDocument): boolean {
    if (languageId !== "lsp") return false;
    return uri.scheme === "untitled" || vscode.workspace.fs.isWritableFileSystem(uri.scheme) === true;
}
