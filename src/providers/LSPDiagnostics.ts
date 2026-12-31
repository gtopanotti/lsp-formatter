import * as vscode from "vscode";
import { e_fonte_do_usuario, e_lsp } from "../arquivos";
import { BuscaDoCorpo } from "../busca_do_corpo";
import { analisar } from "../sintaxe/analisar";
import { Arvore } from "../sintaxe/arvore";
import { Problema, listar_problemas } from "../sintaxe/problemas";
import { RegrasLigadas } from "../sintaxe/regras";

/* Pausa na digitação até conferir de novo: a linha pela metade quase sempre tem erro */
const ATRASO_MS = 500;

/* Sublinha os problemas dos documentos LSP abertos, que aparecem também no painel Problemas */
export class LSPDiagnostics implements vscode.Disposable {
    private readonly colecao = vscode.languages.createDiagnosticCollection("lsp");
    /* Documento alterado que ainda vai ser conferido, pela URI */
    private readonly pendentes = new Map<string, NodeJS.Timeout>();
    /* Procura em outros arquivos que ainda não terminou, pela URI */
    private readonly procuras = new Map<string, vscode.CancellationTokenSource>();
    /* Dos documentos que chamam função que não está neles: as que a última procura não achou em nenhum arquivo */
    private readonly sem_corpo = new Map<string, ReadonlySet<string>>();
    private readonly eventos: vscode.Disposable[];

    constructor(private readonly busca: BuscaDoCorpo) {
        const { workspace } = vscode;
        this.eventos = [
            workspace.onDidOpenTextDocument((documento) => this.atualizar(documento)),
            workspace.onDidChangeTextDocument((mudanca) => {
                if (mudanca.contentChanges.length) this.agendar(mudanca.document);
            }),
            // * Trocar a linguagem do documento também passa por aqui: o VS Code o fecha e abre de novo
            workspace.onDidCloseTextDocument((documento) => {
                this.cancelar(documento);
                this.sem_corpo.delete(documento.uri.toString());
                this.colecao.delete(documento.uri);
            }),
            // * O arquivo salvo pode ter ganhado ou perdido a função que os outros chamam
            workspace.onDidSaveTextDocument((salvo) => {
                if (!e_lsp(salvo)) return;
                for (const documento of workspace.textDocuments)
                    if (documento !== salvo && this.sem_corpo.has(documento.uri.toString())) this.atualizar(documento);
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

    /* Confere o documento agora e devolve o que ficou sublinhado. O aviso de função que não está nele depende dos outros
     * arquivos da pasta e, na primeira vez, só aparece depois de procurar neles. */
    atualizar(documento: vscode.TextDocument): Problema[] {
        this.cancelar(documento);
        if (!e_fonte_do_usuario(documento)) return [];

        const { problemas } = ler_problemas(documento);
        const uri = documento.uri.toString();
        const de_fora = new Set(problemas.flatMap(({ funcao_de_fora }) => funcao_de_fora ?? []));
        if (documento.isUntitled || !de_fora.size) {
            this.sem_corpo.delete(uri);
            return this.publicar(documento, problemas);
        }
        const antes = this.sem_corpo.get(uri) ?? new Set();
        this.sem_corpo.set(uri, antes);
        this.procurar_as_de_fora(documento, problemas, de_fora);
        return this.publicar(documento, so_os_que_valem(problemas, antes));
    }

    private async procurar_as_de_fora(documento: vscode.TextDocument, problemas: Problema[], de_fora: Set<string>) {
        const uri = documento.uri.toString();
        const procura = new vscode.CancellationTokenSource();
        this.procuras.set(uri, procura);
        const existem = await this.busca.quais_existem(documento, de_fora, procura.token);
        if (procura.token.isCancellationRequested) return;
        this.procuras.delete(uri);

        const antes = this.sem_corpo.get(uri);
        const agora = new Set([...de_fora].filter((nome) => !existem.has(nome)));
        this.sem_corpo.set(uri, agora);
        // * O normal é nada ter mudado desde a última pausa na digitação
        if ([...de_fora].some((nome) => agora.has(nome) !== antes?.has(nome)))
            this.publicar(documento, so_os_que_valem(problemas, agora));
    }

    private publicar(documento: vscode.TextDocument, problemas: Problema[]): Problema[] {
        this.colecao.set(
            documento.uri,
            problemas.map((p) => {
                const faixa = faixa_do_problema(documento, p);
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
        if (!e_fonte_do_usuario(documento)) return;
        this.pendentes.set(
            documento.uri.toString(),
            setTimeout(() => this.atualizar(documento), ATRASO_MS)
        );
    }

    private cancelar(documento: vscode.TextDocument) {
        const uri = documento.uri.toString();
        clearTimeout(this.pendentes.get(uri));
        this.pendentes.delete(uri);
        this.procuras.get(uri)?.cancel();
        this.procuras.delete(uri);
    }

    dispose() {
        this.pendentes.forEach((espera) => clearTimeout(espera));
        this.pendentes.clear();
        this.procuras.forEach((procura) => procura.cancel());
        this.procuras.clear();
        this.eventos.forEach((evento) => evento.dispose());
        this.colecao.dispose();
    }
}

/* Os problemas do documento como ele está agora, com o que o LSPDiagnostics só mostra depois de procurar nos outros
 * arquivos */
export function ler_problemas(documento: vscode.TextDocument): { texto: string; arvore: Arvore; problemas: Problema[] } {
    const texto = documento.getText();
    const ligadas = { ...vscode.workspace.getConfiguration("lsp", documento).get<RegrasLigadas>("avisos") };
    // * Ainda sem arquivo, não há pasta em que procurar: seria acusar qualquer função que não está no trecho
    if (documento.isUntitled) ligadas.funcaoSemDefinir = ligadas.funcaoSemCorpo = false;
    const arvore = analisar(texto);
    return { texto, arvore, problemas: listar_problemas(texto, arvore, ligadas) };
}

export function faixa_do_problema(documento: vscode.TextDocument, { inicio, fim }: Problema): vscode.Range {
    return new vscode.Range(documento.positionAt(inicio), documento.positionAt(fim));
}

/* Sem o aviso das funções que não estão no documento e podem estar em outro arquivo */
function so_os_que_valem(problemas: Problema[], sem_corpo: ReadonlySet<string>): Problema[] {
    return problemas.filter(({ funcao_de_fora }) => !funcao_de_fora || sem_corpo.has(funcao_de_fora));
}
