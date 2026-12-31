import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";
import { ate, chega_a } from "../apoio";

const { commands, window, workspace } = vscode;

async function abrir(content: string): Promise<vscode.TextEditor> {
    const doc = await workspace.openTextDocument({ language: "lsp", content });
    const editor = await window.showTextDocument(doc, { preview: false });
    editor.options = { insertSpaces: false, tabSize: 4 };
    return editor;
}

/* A linha e o que vem depois do cursor nela: diz se ele continua ao lado do mesmo código. Os comandos aplicam a edição
 * antes de terminar, mas a mudança dos cursores chega depois à extensão: conferir com o chega_a. */
const no_cursor = ({ document, selection }: vscode.TextEditor) => {
    const { line, character } = selection.active;
    return `${line} ${document.lineAt(line).text.slice(character)}`;
};

/* Sem valor, volta ao padrão */
const usar_formatador = (valor?: "atual") =>
    workspace.getConfiguration("lsp").update("formatador", valor, vscode.ConfigurationTarget.Global);

suite("Formatar a seleção e a função (F5)", () => {
    const originais = { showErrorMessage: window.showErrorMessage, setStatusBarMessage: window.setStatusBarMessage };
    let caixas: string[] = [];
    let barra: string[] = [];

    setup(() => {
        caixas = [];
        barra = [];
        Object.assign(window, {
            showErrorMessage: async (m: string) => void caixas.push(m),
            setStatusBarMessage: (m: string) => {
                barra.push(m);
                return { dispose: () => undefined };
            },
        });
    });
    teardown(async () => {
        Object.assign(window, originais);
        await usar_formatador();
    });

    suite("Formatar Seleção", () => {
        const formatar = () => commands.executeCommand("editor.action.formatSelection");

        test("muda só os comandos selecionados e mantém a seleção neles", async () => {
            const ed = await abrir("nA=1;\nSe (nX=1){nB=2;}\nnC=3;\nnD=4;");
            ed.selection = new vscode.Selection(1, 10, 2, 5); // * do "nB" ao fim do "nC=3;"
            await formatar();
            assert.strictEqual(ed.document.getText(), "nA=1;\nSe(nX = 1)\n{\n\tnB = 2;\n}\nnC = 3;\nnD=4;");
            const selecao = ({ anchor, active }: vscode.Selection) => [anchor.line, active.line, active.character];
            await chega_a(() => selecao(ed.selection), [3, 5, 7]);
        });

        test("sem seleção, a linha do cursor; em linha em branco, nada", async () => {
            const ed = await abrir("nA=1;\n\nnB=2;");
            ed.selection = new vscode.Selection(2, 3, 2, 3);
            await formatar();
            assert.strictEqual(ed.document.getText(), "nA=1;\n\nnB = 2;");
            await chega_a(() => no_cursor(ed), "2 2;");
            ed.selection = new vscode.Selection(1, 0, 1, 0);
            await formatar();
            assert.strictEqual(ed.document.getText(), "nA=1;\n\nnB = 2;");
            assert.deepStrictEqual([caixas, barra], [[], []]);
        });

        test("várias seleções", async () => {
            const ed = await abrir("nA=1;\nnB=2;\nnC=3;\nnD=4;");
            ed.selections = [new vscode.Selection(0, 0, 0, 5), new vscode.Selection(2, 0, 2, 5)];
            await formatar();
            assert.strictEqual(ed.document.getText(), "nA = 1;\nnB=2;\nnC = 3;\nnD=4;");
        });

        test("erro em outro lugar não impede; na seleção, o motivo vai para a barra de status", async () => {
            const ed = await abrir("nX = ;\nnA=1;\nnB=(2;");
            ed.selection = new vscode.Selection(1, 0, 1, 5);
            await formatar();
            assert.strictEqual(ed.document.getText(), "nX = ;\nnA = 1;\nnB=(2;");
            assert.deepStrictEqual([caixas, barra], [[], []]);

            ed.selection = new vscode.Selection(2, 0, 2, 6);
            await formatar();
            const nome = path.basename(ed.document.fileName);
            assert.strictEqual(ed.document.getText(), "nX = ;\nnA = 1;\nnB=(2;");
            assert.deepStrictEqual(barra, [
                `$(warning) Trecho de ${nome} não foi formatado: Esperando ")" (linha 3)`,
            ]);
            assert.deepStrictEqual(caixas, []);
        });

        test("código certo que o formatador atual não lê: caixa de mensagem, com a posição no documento", async () => {
            const ed = await abrir("nA=1;\nnB=nX*-1;\nnC=3;");
            ed.selection = new vscode.Selection(1, 0, 1, 9);
            await usar_formatador("atual");
            await formatar();
            assert.strictEqual(ed.document.getText(), "nA=1;\nnB=nX*-1;\nnC=3;");
            assert.strictEqual(caixas.length, 1);
            assert.match(caixas[0], /^Trecho de .* não foi formatado\. O formatador não conseguiu.*\(2:\d+\)$/);
            assert.deepStrictEqual(barra, []);

            // * O novo, que é o padrão, lê
            await usar_formatador();
            await formatar();
            assert.strictEqual(ed.document.getText(), "nA=1;\nnB = nX * -1;\nnC=3;");
        });
    });

    suite("Formatar a Função Atual", () => {
        test("só a função em que o cursor está, com o cursor no mesmo comando", async () => {
            const ed = await abrir("nA=1;\nFuncao Um();\n{nB=2; nC=3;}\nFuncao Dois();\n{nD=4;}");
            ed.selection = new vscode.Selection(2, 7, 2, 7); // * no "nC"
            await commands.executeCommand("lsp.formatarFuncao");
            assert.strictEqual(
                ed.document.getText(),
                "nA=1;\nFuncao Um();\n{\n\tnB = 2;\n\tnC = 3;\n}\nFuncao Dois();\n{nD=4;}"
            );
            await chega_a(() => no_cursor(ed), "4 nC = 3;");
            await commands.executeCommand("undo");
            assert.ok(ed.document.getText().includes("{nB=2; nC=3;}"), "desfaz de uma vez só");
        });

        test("mantém o cursor com mais de 1.000 edições, que o VS Code junta em uma", async () => {
            const corpo = Array.from({ length: 700 }, (_, i) => `Se(nX=${i}){nY=${i};}`).join("\n");
            const ed = await abrir(`nA=1;\nFuncao Um();\n{\n${corpo}\n}\nnZ=1;`);
            ed.selection = new vscode.Selection(353, 0, 353, 0);
            await commands.executeCommand("lsp.formatarFuncao");
            assert.strictEqual(ed.document.lineCount, 5 + 700 * 4);
            await chega_a(() => no_cursor(ed), `${3 + 350 * 4} Se(nX = 350)`);
            assert.ok(ed.document.getText().startsWith("nA=1;\n") && ed.document.getText().endsWith("\nnZ=1;"));
        });

        test("fora de uma função, só avisa", async () => {
            const ed = await abrir("nA=1;\nFuncao Um();\n{nB=2;}");
            ed.selection = new vscode.Selection(0, 0, 0, 0);
            await commands.executeCommand("lsp.formatarFuncao");
            assert.strictEqual(ed.document.getText(), "nA=1;\nFuncao Um();\n{nB=2;}");
            assert.deepStrictEqual(caixas, []);
            assert.strictEqual(barra.length, 1);
        });
    });

    suite("Formatar ao colar", () => {
        const config = () => workspace.getConfiguration("editor", { languageId: "lsp" });
        const ligar = (valor?: boolean) =>
            config().update("formatOnPaste", valor, vscode.ConfigurationTarget.Global, true);
        suiteSetup(() => ligar(true));
        suiteTeardown(() => ligar());

        /* O mesmo comando do Ctrl+V, com o texto na mão para não mexer na área de transferência do usuário. Sem o foco
         * no editor, o comando não chega a ele: aí tenta de novo. A formatação vem depois de colar. */
        async function colar(ed: vscode.TextEditor, linha: number, coluna: number, text: string) {
            ed.selection = new vscode.Selection(linha, coluna, linha, coluna);
            const { version } = ed.document;
            await ate(async () => {
                await commands.executeCommand("workbench.action.focusActiveEditorGroup");
                await commands.executeCommand("paste", { text, pasteOnNewLine: false, multicursorText: null });
                return ed.document.version !== version;
            }, "colar o texto");
        }

        test("formata o que foi colado, na indentação de onde está", async () => {
            const ed = await abrir("{\n  nA=1;\n\n  nD=4;\n}");
            await colar(ed, 2, 0, "Se (nX=1) { nB=2; }\nnC=3;");
            const formatado = "{\n  nA=1;\n  Se(nX = 1)\n  {\n      nB = 2;\n  }\n  nC = 3;\n  nD=4;\n}";
            await chega_a(() => [ed.document.getText(), no_cursor(ed)], [formatado, "6 "]);
        });

        test("trecho incompleto: fica como foi colado, sem caixa de mensagem e sem mexer no que está embaixo", async () => {
            for (const [colado, motivo] of [
                ["Se (nX=1)\n{\nnB=2;", /"\{" sem fechar \(linha 1\)$/],
                ["nB=(2", /Esperando "\)" \(linha 3\)$/],
                ["Se (nX=1)", /o comando vai da linha 3 à 4\. Para formatar, selecione ele todo$/],
            ] as [string, RegExp][]) {
                const ed = await abrir("{\n  nA=1;\n\n  nD=4;\n}");
                barra = [];
                await colar(ed, 2, 0, colado);
                await ate(() => barra.length, `o aviso depois de colar ${colado}`);
                const como_ficou = [`{\n  nA=1;\n${colado}\n  nD=4;\n}`, `${1 + colado.split("\n").length} `];
                await chega_a(() => [ed.document.getText(), no_cursor(ed)], como_ficou);
                assert.strictEqual(barra.length, 1, colado);
                assert.match(barra[0], motivo);
            }
            assert.deepStrictEqual(caixas, []);
        });

        test("código certo que o formatador atual não lê: só a barra de status", async () => {
            await usar_formatador("atual");
            const ed = await abrir("nA=1;\n");
            await colar(ed, 1, 0, "nB=nX*-1;");
            await ate(() => barra.length, "o aviso depois de colar");
            await chega_a(() => ed.document.getText(), "nA=1;\nnB=nX*-1;");
            assert.deepStrictEqual(caixas, []);
            assert.strictEqual(barra.length, 1);
        });

        test("no meio de um comando, formata o comando", async () => {
            const ed = await abrir("nA=1;\nnB=;\nnC=3;");
            await colar(ed, 1, 3, "nX+1");
            await chega_a(() => ed.document.getText(), "nA=1;\nnB = nX + 1;\nnC=3;");
        });
    });
});
