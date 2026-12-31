import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { IndiceDeFuncoes } from "../../indice_de_funcoes";
import { ate, chega_a } from "../apoio";

const { workspace, commands } = vscode;

/* Roda numa janela com a pasta temporária "regras" aberta (ver runTest.ts) */
suite("Procurar função em todos os arquivos, Ctrl+T (E5)", () => {
    const raiz = workspace.workspaceFolders![0].uri.fsPath;
    const no_disco = (nome: string) => path.join(raiz, nome);
    const uri = (nome: string) => vscode.Uri.file(no_disco(nome));
    const INICIAL = "JaEstavaAqui inicial.lsp:0:7";

    function gravar(nome: string, conteudo: string | Buffer) {
        fs.mkdirSync(path.dirname(no_disco(nome)), { recursive: true });
        fs.writeFileSync(no_disco(nome), conteudo);
    }

    /* "Nome arquivo:linha:coluna", em ordem alfabética */
    async function procurar(digitado = ""): Promise<string[]> {
        const achadas = await commands.executeCommand<vscode.SymbolInformation[]>(
            "vscode.executeWorkspaceSymbolProvider",
            digitado
        );
        return achadas
            .map(({ name, location }) => {
                const arquivo = path.relative(raiz, location.uri.fsPath).replace(/\\/g, "/");
                return `${name} ${arquivo}:${location.range.start.line}:${location.range.start.character}`;
            })
            .sort();
    }

    /* O aviso de que o disco mudou leva uns 100 ms para chegar */
    async function ate_achar(...esperadas: string[]) {
        let achadas: string[] = [];
        for (let i = 0; i < 100; i++) {
            achadas = await procurar();
            if (String(achadas) === String(esperadas)) return;
            await new Promise((r) => setTimeout(r, 50));
        }
        assert.deepStrictEqual(achadas, esperadas);
    }

    async function editar(documento: vscode.TextDocument, texto: string) {
        const edicao = new vscode.WorkspaceEdit();
        edicao.replace(documento.uri, new vscode.Range(0, 0, documento.lineCount, 0), texto);
        assert.ok(await workspace.applyEdit(edicao));
    }

    /* Como o usuário abre. Com o openTextDocument, o documento continuaria na memória depois de fechado. */
    async function abrir(nome: string): Promise<vscode.TextDocument> {
        await commands.executeCommand("vscode.open", uri(nome), { preview: false });
        const { document } = vscode.window.activeTextEditor!;
        assert.strictEqual(document.fileName, no_disco(nome));
        return document;
    }

    /* Sem salvar */
    async function fechar(documento: vscode.TextDocument) {
        assert.strictEqual(vscode.window.activeTextEditor?.document, documento);
        await commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        for (let i = 0; i < 100 && !documento.isClosed; i++) await new Promise((r) => setTimeout(r, 50));
        assert.ok(documento.isClosed, "o documento não fechou");
    }

    /* Insiste um pouco: o VS Code pode estar segurando a pasta */
    const apagar = (nome: string) =>
        fs.rmSync(no_disco(nome), { recursive: true, maxRetries: 5, retryDelay: 200 });

    /* Cada teste começa e termina só com o arquivo inicial */
    teardown(async () => {
        await commands.executeCommand("workbench.action.closeAllEditors");
        for (const nome of fs.readdirSync(raiz))
            if (nome !== "inicial.lsp") apagar(nome);
        await ate_achar(INICIAL);
    });

    test("acha sem nenhum arquivo LSP aberto", async () => {
        assert.deepStrictEqual(workspace.textDocuments.filter((d) => d.languageId === "lsp"), []);
        await ate_achar(INICIAL);
    });

    test("arquivo criado fora do VS Code: só a implementação, com a posição certa", async () => {
        gravar(
            "vendas/pedido.lsp",
            [
                "Definir Funcao GravarPedido(Numero nPed);",
                "Definir Cursor Cur_Pedido;",
                "@ Funcao Comentada(); @",
                "Se (nPed > 0) {",
                "  @ é @ FUNCAO GravarPedido(Numero nPed);",
                "  Inicio",
                "  Fim;",
                "}",
                "Funcao ;",
            ].join("\r\n")
        );
        gravar("MAIUSCULA.LSP", "Funcao Um(); { }");
        gravar("tela.lspt", "Funcao Dois(); { }");
        gravar("nota.txt", "Funcao Tres(); { }");
        await ate_achar("Dois tela.lspt:0:7", "GravarPedido vendas/pedido.lsp:4:15", INICIAL, "Um MAIUSCULA.LSP:0:7");
    });

    test("arquivo que não é UTF-8, com acento no nome e antes dele; as posições são as do VS Code", async () => {
        const FONTE = "@ ação @ Funcao Atualização(); { }\rFuncao Seguinte(); { }\n";
        gravar("cp1252.lsp", Buffer.from(FONTE, "latin1"));
        gravar("com_bom.lsp", "\ufeff" + FONTE);
        gravar("utf8.lsp", FONTE);
        const esperadas = ["com_bom.lsp", "cp1252.lsp", "utf8.lsp"].flatMap((nome) => [
            `Atualização ${nome}:0:16`,
            `Seguinte ${nome}:1:7`,
        ]);
        await ate_achar(...[...esperadas, INICIAL].sort());

        for (const nome of ["com_bom.lsp", "cp1252.lsp", "utf8.lsp"]) {
            const documento = await abrir(nome);
            const palavra = (linha: number, de: number, tamanho: number) =>
                documento.getText(new vscode.Range(linha, de, linha, de + tamanho));
            const atualizacao = nome === "cp1252.lsp" ? "Atualiza\ufffd\ufffdo" : "Atualização";
            assert.deepStrictEqual([palavra(0, 16, 11), palavra(1, 7, 8)], [atualizacao, "Seguinte"], nome);
            await fechar(documento);
        }
    });

    test("não abre os arquivos nem publica avisos deles", async () => {
        gravar("com_erro.lsp", "Funcao ComErro(); { nX = ; }");
        await ate_achar("ComErro com_erro.lsp:0:7", INICIAL);
        await new Promise((r) => setTimeout(r, 700)); // * Mais que o atraso do LSPDiagnostics
        assert.deepStrictEqual(workspace.textDocuments.filter((d) => d.languageId === "lsp"), []);
        assert.deepStrictEqual(vscode.languages.getDiagnostics(uri("com_erro.lsp")), []);
    });

    test("alterar sem salvar, desfazer, salvar e alterar fora do VS Code", async () => {
        gravar("a.lsp", "Funcao Antiga(); { }");
        await ate_achar("Antiga a.lsp:0:7", INICIAL);

        let documento = await abrir("a.lsp");
        await editar(documento, "\nFuncao Nova(); { }");
        assert.deepStrictEqual(await procurar(), [INICIAL, "Nova a.lsp:1:7"]);
        await fechar(documento);
        assert.deepStrictEqual(await procurar(), ["Antiga a.lsp:0:7", INICIAL]);

        documento = await abrir("a.lsp");
        await editar(documento, "\nFuncao Nova(); { }");
        assert.ok(await documento.save());
        assert.deepStrictEqual(await procurar(), [INICIAL, "Nova a.lsp:1:7"]);
        await fechar(documento);
        assert.deepStrictEqual(await procurar(), [INICIAL, "Nova a.lsp:1:7"]);

        gravar("a.lsp", "\n\nFuncao DeFora(); { }");
        await ate_achar("DeFora a.lsp:2:7", INICIAL);
    });

    test("renomear e apagar arquivo, dentro e fora do VS Code", async () => {
        gravar("a.lsp", "Funcao A(); { }");
        await ate_achar("A a.lsp:0:7", INICIAL);
        fs.renameSync(no_disco("a.lsp"), no_disco("b.lsp"));
        await ate_achar("A b.lsp:0:7", INICIAL);

        const edicao = new vscode.WorkspaceEdit();
        edicao.renameFile(uri("b.lsp"), uri("c.lsp"));
        assert.ok(await workspace.applyEdit(edicao));
        await ate_achar("A c.lsp:0:7", INICIAL);
        fs.renameSync(no_disco("c.lsp"), no_disco("c.txt"));
        await ate_achar(INICIAL);
        fs.renameSync(no_disco("c.txt"), no_disco("c.lsp"));
        await ate_achar("A c.lsp:0:7", INICIAL);

        await workspace.fs.delete(uri("c.lsp"));
        await ate_achar(INICIAL);
    });

    test("arquivo apagado que o VS Code ainda tem na memória só conta com alteração por salvar", async () => {
        gravar("a.lsp", "Funcao A(); { }");
        const documento = await workspace.openTextDocument(uri("a.lsp"));
        await ate_achar("A a.lsp:0:7", INICIAL);
        apagar("a.lsp");
        await ate_achar(INICIAL);
        assert.ok(!documento.isClosed);

        await editar(documento, "Funcao B(); { }");
        assert.deepStrictEqual(await procurar(), ["B a.lsp:0:7", INICIAL]);
        await vscode.window.showTextDocument(documento);
        await commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    });

    test("renomear, trocar e apagar a pasta inteira, de que só vem o aviso da pasta", async () => {
        gravar("p/sub/a.lsp", "Funcao A(); { }");
        gravar("outra/sub/a.lsp", "\nFuncao B(); { }");
        await ate_achar("A p/sub/a.lsp:0:7", "B outra/sub/a.lsp:1:7", INICIAL);
        fs.renameSync(no_disco("p"), no_disco("q"));
        await ate_achar("A q/sub/a.lsp:0:7", "B outra/sub/a.lsp:1:7", INICIAL);

        // * As duas trocas chegam juntas, como uma alteração da pasta "q"
        fs.renameSync(no_disco("q"), no_disco("velha"));
        fs.renameSync(no_disco("outra"), no_disco("q"));
        await ate_achar("A velha/sub/a.lsp:0:7", "B q/sub/a.lsp:1:7", INICIAL);

        apagar("q");
        await ate_achar("A velha/sub/a.lsp:0:7", INICIAL);
    });

    test("files.exclude e search.exclude escondem, menos o que está aberto", async () => {
        gravar("escondida/a.lsp", "Funcao A(); { }");
        gravar("copia/b.lsp", "Funcao B(); { }");
        const TODAS = ["A escondida/a.lsp:0:7", "B copia/b.lsp:0:7", INICIAL];
        await ate_achar(...TODAS);

        const excluir = (secao: string, valor?: object) =>
            workspace.getConfiguration(secao).update("exclude", valor, vscode.ConfigurationTarget.Workspace);
        try {
            await excluir("files", { ["**/escondida"]: true });
            await ate_achar("B copia/b.lsp:0:7", INICIAL);
            await excluir("search", { ["**/{copia,xyz}"]: true, ["**/inicial.lsp"]: false, ["**/*.lsp"]: { when: "x" } });
            await ate_achar(INICIAL);

            const documento = await abrir("escondida/a.lsp");
            assert.deepStrictEqual(await procurar(), ["A escondida/a.lsp:0:7", INICIAL]);
            await fechar(documento);
        } finally {
            await excluir("files");
            await excluir("search");
        }
        await ate_achar(...TODAS);
    });

    test("pasta acrescentada e tirada da janela", async () => {
        // * Ao lado da primeira: quem apaga é o runTest.ts, porque o VS Code ainda segura a pasta por um instante
        const outra = path.join(path.dirname(raiz), "outra");
        fs.mkdirSync(outra);
        fs.writeFileSync(path.join(outra, "z.lsp"), "Funcao Zeta(); { }");
        const mudar = async (tirar: number, ...por: { uri: vscode.Uri }[]) => {
            const mudou = new Promise((r) => workspace.onDidChangeWorkspaceFolders(r));
            assert.ok(workspace.updateWorkspaceFolders(1, tirar, ...por));
            await mudou;
        };
        await mudar(0, { uri: vscode.Uri.file(outra) });
        assert.deepStrictEqual(await procurar(), [INICIAL, "Zeta ../outra/z.lsp:0:7"]);
        await mudar(1);
        assert.deepStrictEqual(await procurar(), [INICIAL]);
    });

    test("no Ctrl+T, o caminho escolhe entre as de mesmo nome e o cursor vai para o nome", async () => {
        gravar("vendas/a.lsp", "Funcao GravarPedido(); { }");
        gravar("compras/a.lsp", "nX = 1;\n  Funcao GravarPedido(); { }");
        await ate_achar("GravarPedido compras/a.lsp:1:9", "GravarPedido vendas/a.lsp:0:7", INICIAL);

        assert.strictEqual(vscode.window.activeTextEditor, undefined);
        await commands.executeCommand("workbench.action.quickOpen", "#grped compras");
        // * O Enter não faz nada enquanto a lista está vazia
        await ate(async () => {
            await commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");
            return vscode.window.activeTextEditor;
        }, "abrir o arquivo da função escolhida");
        const editor = vscode.window.activeTextEditor!;
        assert.strictEqual(path.relative(raiz, editor.document.fileName), path.join("compras", "a.lsp"));
        await chega_a(() => [editor.selection.active.line, editor.selection.active.character], [1, 9]);
    });

    test("cancelada no meio, a busca seguinte termina a leitura", async () => {
        for (let i = 0; i < 60; i++) gravar(`muitos/${i}.lsp`, `Funcao F${i}(); { }`);
        const indice = new IndiceDeFuncoes();
        try {
            for (const espera of [0, 1, 5, 20, 40]) {
                const cancelamento = new vscode.CancellationTokenSource();
                const busca = indice.procurar("", cancelamento.token);
                setTimeout(() => cancelamento.cancel(), espera);
                assert.ok([0, 61].includes((await busca).length));
            }
            // * Duas ao mesmo tempo
            const inteira = () => indice.procurar("f", new vscode.CancellationTokenSource().token);
            const [uma, outra] = await Promise.all([inteira(), inteira()]);
            assert.deepStrictEqual([uma.length, outra.length], [60, 60]);
        } finally {
            indice.dispose();
        }
    });
});
