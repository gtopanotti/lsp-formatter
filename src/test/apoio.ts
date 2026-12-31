import * as assert from "assert";
import * as fs from "fs";
import * as vscode from "vscode";
import { LSPCompletionItemProvider } from "../providers/LSPCompletionItemProvider";

/* O que os testes de integração usam para esperar pelo VS Code. Nenhum teste deve esperar um tempo fixo por algo que vai
 * acontecer: com o computador ocupado, o tempo não basta. Tempo fixo só para provar que algo NÃO acontece. */

const { commands, window, workspace } = vscode;

export const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* Bem mais do que qualquer uma das esperas leva, e menos que o limite do mocha: a mensagem diz o que faltou */
const LIMITE = 12000;

/* Espera até a condição valer */
export async function ate(condicao: () => unknown, oque: string) {
    const fim = Date.now() + LIMITE;
    while (!(await condicao())) {
        assert.ok(Date.now() < fim, `não aconteceu em ${LIMITE / 1000} s: ${oque}`);
        await esperar(20);
    }
}

/* Confere um valor que chega à extensão depois do comando, como a posição dos cursores. Além de chegar ao esperado, ele
 * tem de continuar lá por 200 ms: passar por ele no caminho para o lugar errado não vale. */
export async function chega_a<T>(ler: () => T, esperado: T) {
    const igual = () => JSON.stringify(ler()) === JSON.stringify(esperado);
    const fim = Date.now() + LIMITE;
    for (let desde = Date.now(); Date.now() - desde < 200 && Date.now() < fim; await esperar(20))
        if (!igual()) desde = Date.now();
    assert.deepStrictEqual(ler(), esperado);
}

/* Apaga do disco um arquivo ou uma pasta. O VS Code e o antivírus podem estar com ela aberta, e aí o Windows recusa; o
 * "maxRetries" do rmSync não insiste nesse caso (medido no Node 24). */
export const apagar = (caminho: string) =>
    ate(() => {
        try {
            fs.rmSync(caminho, { recursive: true, force: true });
            return true;
        } catch {
            return false;
        }
    }, `apagar ${caminho}`);

/* Na primeira vez que se abre um LSP, o VS Code ainda vai ler a configuração da linguagem e a gramática, e até lá nenhuma
 * regra de indentação roda. Aqui se espera pelas duas, com o que não é regra de indentação: o comando de comentar, que
 * vem da configuração, e o "@" que não se fecha sozinho dentro de um comentário, que precisa da coloração. */
export async function ate_ler_a_linguagem() {
    const documento = await workspace.openTextDocument({ language: "lsp", content: "x" });
    const editor = await window.showTextDocument(documento);
    editor.selection = new vscode.Selection(0, 0, 0, 1);
    await ate(async () => {
        await commands.executeCommand("editor.action.blockComment");
        return documento.getText() === "/* x */";
    }, "ler a configuração da linguagem");
    await ate(async () => {
        await editor.edit((e) => e.replace(new vscode.Range(0, 0, 1, 0), "/* "));
        editor.selection = new vscode.Selection(0, 3, 0, 3);
        await digitar("@");
        return documento.getText() === "/* @";
    }, "ler a gramática");
}

/* Digita no editor ativo, tecla por tecla, como no teclado. O VS Code só reindenta ao digitar numa linha já colorida, e a
 * coloração vem depois da tecla: quem digita dá esse tempo, e aqui ela é forçada antes de cada uma. */
export async function digitar(texto: string) {
    const { document } = window.activeTextEditor!;
    for (const tecla of texto) {
        await commands.executeCommand("editor.action.forceRetokenize");
        const { version } = document;
        await commands.executeCommand("type", { text: tecla });
        // * Sem foco no editor, o comando não faz nada e não dá erro (ver foco.ts)
        assert.notStrictEqual(document.version, version, `a tecla ${JSON.stringify(tecla)} não chegou ao editor`);
    }
}

/* O último pedido de sugestões que o VS Code fez à extensão em cada documento */
const pedidos = new WeakMap<vscode.TextDocument, { versao: number; completa: boolean }>();
const { provideCompletionItems } = LSPCompletionItemProvider.prototype;
LSPCompletionItemProvider.prototype.provideCompletionItems = async function (documento, posicao, token) {
    const versao = documento.version;
    const lista = await provideCompletionItems.call(this, documento, posicao, token);
    pedidos.set(documento, { versao, completa: lista?.isIncomplete === false });
    return lista;
};

/* Espera a lista corresponder ao que está digitado: ou o VS Code já pediu de novo, ou a última resposta estava completa e
 * ele só a filtra */
const lista_em_dia = (documento: vscode.TextDocument) =>
    ate(() => {
        const pedido = pedidos.get(documento);
        return pedido && (pedido.completa || pedido.versao === documento.version);
    }, "o VS Code pedir as sugestões");

/* Digita com a lista de sugestões aberta desde a primeira letra */
export async function digitar_com_a_lista(palavra: string) {
    await digitar(palavra[0]);
    await commands.executeCommand("editor.action.triggerSuggest", { auto: true });
    await lista_em_dia(window.activeTextEditor!.document);
    await digitar(palavra.slice(1));
}

/* O Enter com a lista aberta aceita a sugestão; o comando não faz nada se ela estiver fechada */
export async function aceitar_sugestao() {
    await lista_em_dia(window.activeTextEditor!.document);
    await commands.executeCommand("acceptSelectedSuggestion");
}
