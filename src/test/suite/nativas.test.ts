import * as assert from "assert";
import * as vscode from "vscode";
import { BuscaDoCorpo } from "../../busca_do_corpo";
import { LSPSignatureHelpProvider } from "../../providers/LSPSignatureHelpProvider";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* Abre o fonte com o cursor no "|" */
async function abrir(fonte: string) {
    const offset = fonte.indexOf("|");
    assert.ok(offset >= 0);
    const doc = await vscode.workspace.openTextDocument({ language: "lsp", content: fonte.replace("|", "") });
    const editor = await vscode.window.showTextDocument(doc);
    const pos = doc.positionAt(offset);
    editor.selection = new vscode.Selection(pos, pos);
    await esperar(100);
    return { doc, editor, pos };
}

async function digitar(texto: string) {
    for (const ch of texto) {
        await vscode.commands.executeCommand("type", { text: ch });
        await esperar(60);
    }
}

async function hover(fonte: string) {
    const { doc, pos } = await abrir(fonte);
    const achados = await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider", doc.uri, pos);
    return achados.flatMap((h) => h.contents.map((c) => (c as vscode.MarkdownString).value)).join("\n");
}

async function sugestoes(fonte: string) {
    const { doc, pos } = await abrir(fonte);
    const lista = await vscode.commands.executeCommand<vscode.CompletionList>(
        "vscode.executeCompletionItemProvider",
        doc.uri,
        pos,
        undefined,
        5
    );
    return lista.items.map((item) => ({
        nome: typeof item.label === "string" ? item.label : item.label.label,
        kind: item.kind,
        item,
    }));
}

/* Digita com a lista de sugestões aberta desde a primeira letra. É o que o VS Code faz sozinho, mas só se a
 * janela tiver o foco, e o teste pode estar rodando atrás de outra. */
async function digitar_com_a_lista(palavra: string) {
    await digitar(palavra[0]);
    await vscode.commands.executeCommand("editor.action.triggerSuggest");
    await esperar(300);
    await digitar(palavra.slice(1));
}

/* O Enter com a lista aberta aceita a sugestão; o comando não faz nada se ela estiver fechada */
async function aceitar() {
    await esperar(600);
    await vscode.commands.executeCommand("acceptSelectedSuggestion");
    await esperar(100);
}

const palavras_do_vscode = (valor: string | undefined) =>
    vscode.workspace.getConfiguration("editor").update("wordBasedSuggestions", valor, vscode.ConfigurationTarget.Global);

suite("Hover (I1)", () => {
    test("nativa: assinatura, saída e link", async () => {
        const texto = await hover("IntPara|Alfa(nX, aX);");
        assert.match(texto, /```lsp\nIntParaAlfa\(Numero Num_Origem, Alfa End Alfa_Destino\)\n```/);
        assert.match(texto, /Saída \(`End`\): `Alfa_Destino`/);
        assert.match(texto, /\[Documentação da Senior\]\(https:\/\/documentacao\.senior\.com\.br\/\S+\.htm\)/);
    });

    test("função do arquivo com o contrato, e variável no SQL", async () => {
        const funcao = await hover("@ soma @\nFuncao Somar(Numero End nT);\n{ }\nSo|mar(nX);");
        assert.match(funcao, /```lsp\n@ soma @\nSomar\(Numero End nT\)\n```/);
        assert.match(await hover('Definir Numero nX;\nExecSql "DELETE FROM T WHERE X = :n|X";'), /Definir Numero nX/);
        assert.strictEqual(await hover("Definir Numero nX;\n@ n|X @"), "");
    });
});

suite("Ajuda de parâmetros (I1)", () => {
    async function ajuda(fonte: string) {
        const { doc, pos } = await abrir(fonte);
        return vscode.commands.executeCommand<vscode.SignatureHelp | undefined>(
            "vscode.executeSignatureHelpProvider",
            doc.uri,
            pos
        );
    }

    test("nativa: o parâmetro em que o cursor está e qual é de saída", async () => {
        const achada = await ajuda("IntParaAlfa(nX, |");
        assert.strictEqual(achada?.activeParameter, 1);
        const [assinatura] = achada.signatures;
        assert.strictEqual(assinatura.label, "IntParaAlfa(Numero Num_Origem, Alfa End Alfa_Destino)");
        const [inicio, fim] = assinatura.parameters[1].label as [number, number];
        assert.strictEqual(assinatura.label.slice(inicio, fim), "Alfa End Alfa_Destino");
        assert.match(String(assinatura.parameters[1].documentation), /^Saída/);
        assert.strictEqual(assinatura.parameters[0].documentation, undefined);
    });

    test("função do arquivo; nada na declaração e em método", async () => {
        const achada = await ajuda("Definir Funcao Somar(Numero pA, Numero pB);\nSomar(1, |");
        assert.strictEqual(achada?.signatures[0].label, "Somar(Numero pA, Numero pB)");
        assert.ok(!(await ajuda("Definir Funcao Somar(|")));
        assert.ok(!(await ajuda("Cur_X.AbrirCursor(|")));
    });

    /* O comando do VS Code pede sempre como se fosse pelo atalho, e não pela tecla */
    test("a vírgula digitada no SQL não abre a ajuda, mas não fecha a que está aberta", async () => {
        const { doc, pos } = await abrir('ExecSqlEx("UPDATE T SET A = 1,|');
        const busca = new BuscaDoCorpo();
        const pedir = (isRetrigger: boolean) =>
            new LSPSignatureHelpProvider(busca).provideSignatureHelp(doc, pos, new vscode.CancellationTokenSource().token, {
                triggerKind: vscode.SignatureHelpTriggerKind.TriggerCharacter,
                triggerCharacter: ",",
                isRetrigger,
                activeSignatureHelp: undefined,
            });
        assert.strictEqual(await pedir(false), undefined);
        assert.strictEqual((await pedir(true))?.activeParameter, 0);
        busca.dispose();
    });
});

suite("Autocomplete (I1)", () => {
    teardown(() => palavras_do_vscode(undefined));

    test("nativas e nomes do arquivo, sem repetir as palavras que o VS Code já sugeria", async () => {
        const achadas = await sugestoes('Definir Alfa aNome[10];\n@ observacao @\nANOME = "Coluna";\nintparaalfa(1, aNome);\nx|');
        const com = (nome: string) => achadas.filter((s) => s.nome.toLowerCase() === nome.toLowerCase());
        const nomes = achadas.map((s) => s.nome.toLowerCase());
        assert.deepStrictEqual(nomes.filter((n, i) => nomes.indexOf(n) !== i), []);
        assert.strictEqual(com("aNome")[0]?.kind, vscode.CompletionItemKind.Variable);
        assert.strictEqual(com("IntParaAlfa")[0]?.kind, vscode.CompletionItemKind.Function);
        for (const palavra of ["observacao", "Coluna"])
            assert.strictEqual(com(palavra)[0]?.kind, vscode.CompletionItemKind.Text, palavra);
    });

    test("a nativa em destaque mostra a assinatura e o link", async () => {
        const [primeira] = (await sugestoes("|")).filter((s) => s.kind === vscode.CompletionItemKind.Function);
        assert.match(primeira.item.detail ?? "", /^\w+\(/);
        assert.match((primeira.item.documentation as vscode.MarkdownString).value, /Documentação da Senior/);
    });

    test("palavras de outro documento LSP aberto, conforme a configuração do editor", async () => {
        await abrir("palavraDoVizinho = 1;|");
        const tem = async () => (await sugestoes("x|")).some((s) => s.nome === "palavraDoVizinho");
        assert.ok(await tem());
        await palavras_do_vscode("off");
        assert.ok(!(await tem()));
    });

    test("em comentário e depois do ponto de um objeto desconhecido, só as palavras do VS Code", async () => {
        for (const fonte of ["nX = 1;\nCur_X.|", "nX = 1;\n@ n| @"]) {
            const tipos = new Set((await sugestoes(fonte)).map((s) => s.kind));
            assert.deepStrictEqual([...tipos], [vscode.CompletionItemKind.Text], fonte);
        }
    });

    test("digitando: completa a nativa, mas não atrapalha a palavra reservada", async () => {
        // * Sem as palavras dos documentos que os outros testes deixaram abertos
        await palavras_do_vscode("off");
        const { doc } = await abrir("|");
        await digitar_com_a_lista("intparaal");
        await aceitar();
        assert.strictEqual(doc.getText(), "IntParaAlfa");

        for (const palavra of ["inicio", "senao", "pare", "definir"]) {
            const { doc } = await abrir("|");
            await digitar_com_a_lista(palavra);
            await aceitar();
            assert.strictEqual(doc.getText(), palavra);
        }
    });

    test("digitando: o : dentro do SQL abre a lista das variáveis", async () => {
        const { doc } = await abrir('Definir Numero nCodigo;\nExecSql "DELETE FROM T WHERE X = |";');
        await digitar(":");
        await aceitar();
        assert.strictEqual(doc.lineAt(1).text, 'ExecSql "DELETE FROM T WHERE X = :nCodigo";');
    });
});

suite("Autocomplete depois do ponto (I2)", () => {
    const CURSOR = 'Definir Cursor Cur_X;\nCur_X.SQL "SELECT CodEmp, MAX(NumNfv) Nota FROM E140NFV";\n';
    /* A última linha depois de digitar e aceitar a sugestão */
    const digitar_e_aceitar = async (fonte: string, texto: string) => {
        const { doc } = await abrir(CURSOR + fonte);
        await (texto[0] === "." ? digitar(texto) : digitar_com_a_lista(texto));
        await aceitar();
        return doc.lineAt(doc.lineCount - 1).text;
    };
    // * Sem as palavras dos documentos que os outros testes deixaram abertos
    setup(() => palavras_do_vscode("off"));
    teardown(() => palavras_do_vscode(undefined));

    test("os métodos e as colunas, sem as palavras do VS Code", async () => {
        const achadas = await sugestoes(CURSOR + "nX = Cur_X.|");
        assert.deepStrictEqual(
            achadas.map((s) => s.nome),
            ["CodEmp", "Nota", "SQL", "Achou", "NaoAchou", "AbrirCursor", "Proximo", "FecharCursor"]
        );
        assert.strictEqual(achadas[0].kind, vscode.CompletionItemKind.Field);
        assert.strictEqual((achadas[1].item.label as vscode.CompletionItemLabel).description, "MAX(NumNfv)");
        assert.strictEqual(achadas[7].kind, vscode.CompletionItemKind.Method);
    });

    test("digitando: o . abre a lista, e o método entra com o () se ele ainda não estiver lá", async () => {
        assert.strictEqual(await digitar_e_aceitar("nX = Cur_X|", "."), "nX = Cur_X.CodEmp");
        assert.strictEqual(await digitar_e_aceitar("nX = Cur_X|;", ".not"), "nX = Cur_X.Nota;");
        assert.strictEqual(await digitar_e_aceitar("Cur_X|", ".fec"), "Cur_X.FecharCursor()");
        assert.strictEqual(await digitar_e_aceitar("Cur_X.|();", "pro"), "Cur_X.Proximo();");
    });

    test("digitando: o . de número, comentário e texto não abre nada", async () => {
        assert.strictEqual(await digitar_e_aceitar("nX = 1|;", "."), "nX = 1.;");
        assert.strictEqual(await digitar_e_aceitar("@ Cur_X| @", "."), "@ Cur_X. @");
        assert.strictEqual(await digitar_e_aceitar('aX = "Cur_X|";', "."), 'aX = "Cur_X.";');
    });

    test("hover da coluna: o SELECT dela", async () => {
        assert.match(await hover(CURSOR + "nX = Cur_X.No|ta;"), /SELECT MAX\(NumNfv\) FROM E140NFV/);
    });
});
