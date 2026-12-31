import { createHash } from "crypto";
import * as vscode from "vscode";
import { chave } from "./arquivos";
import { BuscaDoCorpo } from "./busca_do_corpo";
import { FuncaoConhecida } from "./sintaxe/funcoes";
import { descrever_funcoes_implementadas } from "./sintaxe/funcoes_implementadas";

interface Lista {
    funcoes?: FuncaoConhecida[];
    /* Depois disto, é lida de novo na próxima vez */
    validade: number;
    lendo?: Promise<void>;
}

const VALIDADE_MS = 10_000;
/* Quanto o autocomplete espera pela primeira leitura. No disco, ela leva uns 20 ms. */
const ESPERA_MS = 200;

/* As funções implementadas nas pastas próximas de cada documento, para o autocomplete. Ele é pedido enquanto se digita: a
 * lista de antes serve enquanto a nova é lida, e pasta lenta não segura a digitação. */
export class FuncoesDasPastas implements vscode.Disposable {
    private readonly listas = new Map<string, Lista>();
    /* O que há em cada arquivo, enquanto o texto dele é o mesmo */
    private readonly arquivos = new Map<string, { resumo: string; funcoes: FuncaoConhecida[] }>();
    /* Quem volta de outro arquivo pode ter acabado de escrever a função nele */
    private readonly eventos = [
        vscode.window.onDidChangeActiveTextEditor(() => this.listas.clear()),
        vscode.workspace.onDidSaveTextDocument(() => this.listas.clear()),
    ];

    constructor(private readonly busca: BuscaDoCorpo) {}

    /* Undefined se a leitura ainda não acabou: vale pedir de novo */
    async listar(documento: vscode.TextDocument): Promise<FuncaoConhecida[] | undefined> {
        const endereco = chave(documento.uri);
        const lista = this.listas.get(endereco) ?? { validade: 0 };
        this.listas.set(endereco, lista);
        if (!lista.lendo && lista.validade < Date.now()) lista.lendo = this.ler(documento, lista);
        if (!lista.funcoes) await Promise.race([lista.lendo, new Promise((r) => setTimeout(r, ESPERA_MS))]);
        return lista.funcoes;
    }

    private async ler(documento: vscode.TextDocument, lista: Lista) {
        const sem_cancelar = new vscode.CancellationTokenSource();
        try {
            lista.funcoes = await this.busca.listar_funcoes(documento, (uri, texto) => this.ler_arquivo(uri, texto), sem_cancelar.token);
        } finally {
            lista.validade = Date.now() + VALIDADE_MS;
            lista.lendo = undefined;
            sem_cancelar.dispose();
        }
    }

    private ler_arquivo(uri: vscode.Uri, texto: string): FuncaoConhecida[] {
        const resumo = createHash("sha1").update(texto).digest("base64");
        const lido = this.arquivos.get(chave(uri));
        if (lido?.resumo === resumo) return lido.funcoes;
        // * Copiadas: um pedaço de texto cortado com slice mantém o texto inteiro na memória
        const funcoes: FuncaoConhecida[] = JSON.parse(JSON.stringify(descrever_funcoes_implementadas(texto)));
        this.arquivos.set(chave(uri), { resumo, funcoes });
        return funcoes;
    }

    dispose() {
        this.eventos.forEach((evento) => evento.dispose());
    }
}
