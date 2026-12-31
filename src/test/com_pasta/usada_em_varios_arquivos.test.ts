import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { apagar, ate } from "../apoio";

const { commands, window, workspace } = vscode;

/* Autocomplete, Shift+F12 e F2 de função implementada em outro arquivo. Cada teste usa a sua pasta. Vem depois do
 * procurar_funcao.test.ts, que confere o que acontece sem nenhum arquivo LSP aberto. */
suite("Função usada em vários arquivos (E7)", () => {
    const raiz = workspace.workspaceFolders![0].uri.fsPath;
    const uri = (nome: string) => vscode.Uri.file(path.join(raiz, nome));
    const criados = new Set<string>();
    const originais = { info: window.showInformationMessage, aviso: window.showWarningMessage };
    let mensagens: string[] = [];

    function gravar(nome: string, conteudo: string | Buffer) {
        fs.mkdirSync(path.dirname(uri(nome).fsPath), { recursive: true });
        fs.writeFileSync(uri(nome).fsPath, conteudo);
        criados.add(nome.split("/")[0]);
    }
    const abrir = (nome: string) => workspace.openTextDocument(uri(nome));
    const lugar = async (nome: string, palavra: string) => {
        const documento = await abrir(nome);
        return documento.positionAt(documento.getText().indexOf(palavra) + 1);
    };
    const curto = (u: vscode.Uri) => path.relative(raiz, u.fsPath).replace(/\\/g, "/");

    async function referencias(nome: string, palavra: string): Promise<string[]> {
        const onde = await lugar(nome, palavra);
        const achadas = await commands.executeCommand<vscode.Location[]>("vscode.executeReferenceProvider", uri(nome), onde);
        return achadas.map(({ uri, range: { start } }) => `${curto(uri)}:${start.line}:${start.character}`).sort();
    }
    const renomear = async (nome: string, palavra: string, novo: string) =>
        commands.executeCommand<vscode.WorkspaceEdit>("vscode.executeDocumentRenameProvider", uri(nome), await lugar(nome, palavra), novo);
    const sugestoes = async (nome: string) => {
        const documento = await abrir(nome);
        const fim = documento.positionAt(documento.getText().length);
        const { items } = await commands.executeCommand<vscode.CompletionList>("vscode.executeCompletionItemProvider", uri(nome), fim);
        return items;
    };
    const rotulo = ({ label }: vscode.CompletionItem) => (typeof label === "string" ? { label } : label);

    suiteSetup(() => {
        const guardar = (mensagem: string) => {
            mensagens.push(mensagem);
            return Promise.resolve(undefined);
        };
        window.showInformationMessage = guardar as typeof window.showInformationMessage;
        window.showWarningMessage = guardar as typeof window.showWarningMessage;
    });
    suiteTeardown(() => {
        window.showInformationMessage = originais.info;
        window.showWarningMessage = originais.aviso;
    });
    teardown(async () => {
        await commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        await commands.executeCommand("workbench.action.closeAllEditors");
        for (const nome of criados) await apagar(path.join(raiz, nome));
        criados.clear();
        mensagens = [];
    });

    test("Shift+F12: os mesmos lugares, a partir do corpo, da chamada e do Definir Funcao", async () => {
        gravar("refs/corpo.lsp", "@ Lancar @\nFuncao Lancar(); { }");
        gravar("refs/declara.lsp", "Definir Funcao Lancar();\r\nLANCAR();");
        gravar("refs/sub/usa.lsp", "nX = 1; Lancar();");
        gravar("refs/outra/corpo.lsp", "Funcao Lancar(); { }");
        gravar("refs/outra/usa.lsp", "Lancar();");
        const todos = ["refs/corpo.lsp:1:7", "refs/declara.lsp:0:15", "refs/declara.lsp:1:0", "refs/sub/usa.lsp:0:8"];
        assert.deepStrictEqual(await referencias("refs/corpo.lsp", "Lancar()"), todos);
        assert.deepStrictEqual(await referencias("refs/sub/usa.lsp", "Lancar"), todos);
        assert.deepStrictEqual(await referencias("refs/declara.lsp", "Lancar"), todos);
    });

    test("Shift+F12: nativa, variável e função sem corpo ficam no próprio arquivo", async () => {
        gravar("so_aqui/a.lsp", "IntParaAlfa(nCod, aCod);\nSemCorpo();");
        gravar("so_aqui/b.lsp", "IntParaAlfa(nCod, aCod);\nSemCorpo();");
        assert.deepStrictEqual(await referencias("so_aqui/a.lsp", "IntParaAlfa"), ["so_aqui/a.lsp:0:0"]);
        assert.deepStrictEqual(await referencias("so_aqui/a.lsp", "nCod"), ["so_aqui/a.lsp:0:12"]);
        assert.deepStrictEqual(await referencias("so_aqui/a.lsp", "SemCorpo"), ["so_aqui/a.lsp:1:0"]);
    });

    test("F2: muda todos, a partir da chamada, e diz em quais", async () => {
        gravar("troca/corpo.lsp", "Funcao Lancar(); { }\n@ ação Lancar @");
        gravar("troca/usa.lsp", "Lancar();");
        gravar("troca/sub/usa.lsp", "@ é @ Lancar();\r\nLancar();");
        const caixa = await commands.executeCommand<{ placeholder: string }>(
            "vscode.prepareRename",
            uri("troca/usa.lsp"),
            await lugar("troca/usa.lsp", "Lancar")
        );
        assert.strictEqual(caixa.placeholder, "Lancar");
        // * Como na caixa do F2: o VS Code salva em seguida os que mudaram (files.refactoring.autoSave)
        const edicao = await renomear("troca/usa.lsp", "Lancar", "Salvar");
        assert.ok(await workspace.applyEdit(edicao, { isRefactoring: true }));
        const texto = async (nome: string) => {
            await ate(() => fs.readFileSync(uri(nome).fsPath, "utf8").includes("Salvar"), `salvar ${nome}`);
            return fs.readFileSync(uri(nome).fsPath, "utf8");
        };
        assert.strictEqual(await texto("troca/usa.lsp"), "Salvar();");
        assert.strictEqual(await texto("troca/corpo.lsp"), "Funcao Salvar(); { }\n@ ação Lancar @");
        assert.strictEqual(await texto("troca/sub/usa.lsp"), "@ é @ Salvar();\r\nSalvar();");
        assert.deepStrictEqual(mensagens, [`"Lancar" muda também em: corpo.lsp, ${path.join("sub", "usa.lsp")}.`]);
    });

    test("F2: arquivo que o VS Code abriria com os acentos trocados impede", async () => {
        gravar("acentos/corpo.lsp", "Funcao Lancar(); { }");
        gravar("acentos/usa.lsp", Buffer.from("@ ação @ Lancar();", "latin1"));
        await assert.rejects(renomear("acentos/corpo.lsp", "Lancar", "Salvar"), /abre "usa\.lsp" na codificação errada/);
        // * Sem nada a mudar nele, não
        gravar("acentos/usa.lsp", Buffer.from("@ ação @ Outra();", "latin1"));
        await ate(async () => (await abrir("acentos/usa.lsp")).getText().includes("Outra"), "o VS Code ler o arquivo de novo");
        assert.strictEqual((await renomear("acentos/corpo.lsp", "Lancar", "Salvar")).size, 1);
    });

    test("F2: dois corpos na mesma pasta", async () => {
        gravar("dois/a.lsp", "Funcao Lancar(); { }");
        gravar("dois/b.lsp", "Funcao Lancar(); { }");
        gravar("dois/usa.lsp", "Lancar();");
        await assert.rejects(renomear("dois/usa.lsp", "Lancar", "Salvar"), /corpo em mais de um arquivo da mesma pasta \(a\.lsp, b\.lsp\)/);
        const edicao = await renomear("dois/a.lsp", "Lancar", "Salvar");
        assert.deepStrictEqual(edicao.entries().map(([u]) => curto(u)), ["dois/a.lsp"]);
        assert.match(mensagens[0], /só mudou neste arquivo\. .* em: b\.lsp\. .* usa: usa\.lsp\.$/);
    });

    test("autocomplete: as da pasta e das de cima, com a assinatura, o contrato e o arquivo", async () => {
        gravar("lista/global.lsp", "Funcao DaGlobal(Numero pA, Alfa End pB); { }\nFuncao Repetida(); { }\nFuncao IntParaAlfa(); { }");
        gravar("lista/tela/interface.lsp", "@ Grava o pedido @\nFuncao DaTela(); { }\nFuncao Repetida(Numero pX); { }");
        gravar("lista/tela/sub/longe.lsp", "Funcao DaSub(); { }");
        gravar("lista/tela/acao.lsp", "Funcao DaqUi(); { }\nnX = 1;\nD");
        const itens = await sugestoes("lista/tela/acao.lsp");
        const da = (nome: string) => itens.filter((i) => rotulo(i).label === nome && i.kind === vscode.CompletionItemKind.Function);
        const [global] = da("DaGlobal");
        assert.strictEqual(rotulo(global).description, path.join("..", "global.lsp"));
        assert.strictEqual(global.detail, "DaGlobal(Numero pA, Alfa End pB)");
        const [tela] = da("DaTela");
        assert.strictEqual(rotulo(tela).description, "interface.lsp");
        assert.match((tela.documentation as vscode.MarkdownString).value, /@ Grava o pedido @/);
        assert.deepStrictEqual(da("Repetida").map((i) => i.detail), ["Repetida(Numero pX)"]);
        assert.deepStrictEqual([da("DaSub").length, da("DaqUi").length, da("IntParaAlfa").length], [0, 1, 1]);
        assert.strictEqual(rotulo(da("IntParaAlfa")[0]).description, undefined);
    });

    test("autocomplete: a função recém-criada em outro arquivo aparece ao voltar", async () => {
        gravar("volta/corpo.lsp", "nX = 1;\n");
        gravar("volta/acao.lsp", "nX = 1;\nG");
        const tem = async () => (await sugestoes("volta/acao.lsp")).some((i) => rotulo(i).description === "corpo.lsp");
        await window.showTextDocument(uri("volta/acao.lsp"), { preview: false });
        assert.strictEqual(await tem(), false);
        const editor = await window.showTextDocument(uri("volta/corpo.lsp"), { preview: false });
        await editor.edit((e) => e.insert(new vscode.Position(1, 0), "Funcao GravarTudo(); { }"));
        await window.showTextDocument(uri("volta/acao.lsp"), { preview: false });
        // * O aviso de que o editor mudou chega à extensão depois do comando
        await ate(tem, "a função nova aparecer");
        await window.showTextDocument(uri("volta/corpo.lsp"), { preview: false });
        await commands.executeCommand("workbench.action.files.revert");
    });
});
