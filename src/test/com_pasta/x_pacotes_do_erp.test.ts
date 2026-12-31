import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { e_arquivo_lsp, listar_pastas_abertas } from "../../arquivos";
import { apagar } from "../apoio";

const { workspace, commands, window } = vscode;

/* Roda na janela com a pasta temporária "regras" aberta (ver runTest.ts), depois do procurar_funcao.test.ts, que
 * confere o que acontece sem nenhum arquivo LSP aberto. Os pacotes são inventados. */
suite("Fontes dos pacotes exportados do ERP (R1)", () => {
    const raiz = workspace.workspaceFolders![0].uri.fsPath;
    const no_disco = (nome: string) => path.join(raiz, nome);
    const uri = (nome: string) => vscode.Uri.file(no_disco(nome));
    const relativo = (u: vscode.Uri) => path.relative(raiz, u.fsPath).replace(/\\/g, "/");
    const token = () => new vscode.CancellationTokenSource().token;
    const cp1252 = (texto: string) => Buffer.from(texto, "latin1"); // * Iguais, nos caracteres usados aqui
    const utf8 = (texto: string) => Buffer.from(texto, "utf8");
    const mostrar_aviso = window.showWarningMessage;
    let avisos: string[];
    /* Se o usuário clica no botão do aviso */
    let clicar: boolean;

    function gravar(nome: string, conteudo: string | Buffer = "") {
        fs.mkdirSync(path.dirname(no_disco(nome)), { recursive: true });
        fs.writeFileSync(no_disco(nome), conteudo);
    }

    async function inserir_no_comeco(documento: vscode.TextDocument, texto: string) {
        const edicao = new vscode.WorkspaceEdit();
        edicao.insert(documento.uri, new vscode.Position(0, 0), texto);
        assert.ok(await workspace.applyEdit(edicao));
    }

    async function ate(pronto: () => unknown) {
        for (let i = 0; i < 100 && !(await pronto()); i++) await new Promise((r) => setTimeout(r, 50));
    }

    setup(() => {
        avisos = [];
        clicar = false;
        window.showWarningMessage = ((mensagem: string, botao?: string) => {
            avisos.push(mensagem);
            return Promise.resolve(clicar ? botao : undefined);
        }) as typeof window.showWarningMessage;
    });
    teardown(async () => {
        window.showWarningMessage = mostrar_aviso;
        await commands.executeCommand("workbench.action.closeAllEditors");
        for (const nome of fs.readdirSync(raiz))
            if (nome !== "inicial.lsp") await apagar(no_disco(nome));
    });

    test("quais arquivos são de pacote: o VS Code, o Ctrl+T e as outras buscas concordam", async () => {
        const DE_PACOTE = [
            "Regras/SARG901.LSP/Rule.txt",
            "sarg902.lsp/RULE.TXT",
            "SARG903.LSP/Rule.txt",
            "Formulários SGI/interface/I_Teste/rule.txt",
            "Formulários SGI/interface/I_Teste/tables/USU_TTeste/actions/a_Gravar/rule.txt",
            "Formulários SGI/interface/I_Teste/rule.txt".normalize("NFD"),
            "Formularios SGI/interface/I_Teste/rule.txt",
            "Web Services/interno/teste/porta/Rule.txt",
            "ImpExp/SAEX90001/ExpProcBegin.txt",
            "ImpExp/SAIM90001/Sections/Registro_1/ImpProcEachRead.txt",
        ];
        const OUTROS = [
            "Rule.txt",
            "Regras/leia.txt",
            "Regras/SARG901.LSP/notas.txt",
            "Regras/rascunhos/Rule.txt",
            "Formulários SGI/notas.txt",
            "Web Services/externo/porta/Rule.txt",
            "Web Services/interno/teste/porta/notas.txt",
            "ImpExp/SAEX90001/Processados.txt",
            "ImpExp/SAEX90001/Rule.txt",
            "outra/ExpProcBegin.txt",
        ];
        for (const nome of [...DE_PACOTE, ...OUTROS]) gravar(nome, "nX = 1;\r\n");
        for (const nome of [...DE_PACOTE, ...OUTROS]) {
            const { languageId } = await workspace.openTextDocument(uri(nome));
            assert.strictEqual(languageId, DE_PACOTE.includes(nome) ? "lsp-pacote" : "plaintext", nome);
            assert.strictEqual(e_arquivo_lsp(uri(nome)), DE_PACOTE.includes(nome), nome);
        }
        const achados = (await listar_pastas_abertas(token())).map(relativo);
        assert.deepStrictEqual(achados.sort(), [...DE_PACOTE, "inicial.lsp"].sort());
    });

    const FONTE = '@ situação @\r\nMensagem(Erro, "Não é válido");\r\n';
    const ASCII = 'Mensagem(Erro, "ok");\r\n';
    const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

    test("editar e salvar mantém a codificação, byte a byte, no pacote e no .lsp", async () => {
        const casos: [string, Buffer, Buffer][] = [
            ["SARG911.LSP/Rule.txt", cp1252(FONTE), cp1252("@ ção @" + FONTE)],
            ["SARG912.LSP/Rule.txt", cp1252(ASCII), cp1252("@ ção @" + ASCII)],
            ["SARG913.LSP/Rule.txt", cp1252(""), cp1252("@ ção @")],
            ["SARG914.LSP/Rule.txt", cp1252("\r\nnX = 1;".repeat(9000) + "@ é @"), cp1252("@ ção @" + "\r\nnX = 1;".repeat(9000) + "@ é @")],
            ["com_acento.lsp", utf8(FONTE), utf8("@ ção @" + FONTE)],
            ["so_ascii.lsp", utf8(ASCII), utf8("@ ção @" + ASCII)],
            ["vazio.lsp", utf8(""), utf8("@ ção @")],
            ["com_bom.lsp", Buffer.concat([BOM, utf8(FONTE)]), Buffer.concat([BOM, utf8("@ ção @" + FONTE)])],
        ];
        for (const [nome, antes, depois] of casos) {
            gravar(nome, antes);
            const { document } = await window.showTextDocument(uri(nome));
            assert.ok(!document.getText().includes("\ufffd"), nome);
            await inserir_no_comeco(document, "@ ção @");
            assert.ok(await document.save(), nome);
            assert.ok(fs.readFileSync(no_disco(nome)).equals(depois), nome);
        }
        assert.deepStrictEqual(avisos, []);
    });

    test("nem a detecção automática ligada pelo usuário muda a codificação do pacote", async () => {
        const files = workspace.getConfiguration("files");
        await files.update("autoGuessEncoding", true, vscode.ConfigurationTarget.Global);
        try {
            // * Com ela, o VS Code acha que este texto é cirílico
            gravar("SARG921.LSP/Rule.txt", cp1252(FONTE));
            const documento = await workspace.openTextDocument(uri("SARG921.LSP/Rule.txt"));
            assert.strictEqual(documento.getText(), FONTE);
        } finally {
            await files.update("autoGuessEncoding", undefined, vscode.ConfigurationTarget.Global);
        }
    });

    test("formatar e salvar: só muda o que a formatação mudou", async () => {
        const nome = "Regras/SARG931.LSP/Rule.txt";
        gravar(nome, cp1252("@ ação @\r\nnA=1;\r\nMensagem(Erro,\"não\");\r\n"));
        const { document } = await window.showTextDocument(uri(nome));
        await commands.executeCommand("editor.action.formatDocument");
        await ate(() => document.isDirty);
        assert.ok(await document.save());
        const esperado = cp1252("@ ação @\r\nnA = 1;\r\nMensagem(Erro, \"não\");");
        assert.strictEqual(fs.readFileSync(no_disco(nome)).toString("latin1"), esperado.toString("latin1"));
    });

    test("avisa quando os acentos foram lidos na codificação errada", async () => {
        gravar("SARG941.LSP/Rule.txt", utf8(FONTE));
        gravar("antigo.lsp", cp1252(FONTE));
        gravar("certo.lsp", utf8(FONTE));
        for (const nome of ["certo.lsp", "SARG941.LSP/Rule.txt", "antigo.lsp"])
            await window.showTextDocument(uri(nome), { preview: false });
        await ate(() => avisos.length === 2);
        assert.deepStrictEqual(
            avisos.map((a) => a.match(/"(.*)" .* está em (.*) e foi/)!.slice(1)).sort(),
            [["Rule.txt", "UTF-8"], ["antigo.lsp", "Windows 1252"]]
        );
    });

    test("o botão do aviso reabre na codificação certa, e salvar mantém os acentos", async () => {
        clicar = true;
        for (const [nome, codificar] of [["SARG951.LSP/Rule.txt", utf8], ["trocado.lsp", cp1252]] as const) {
            gravar(nome, codificar(FONTE));
            const { document } = await window.showTextDocument(uri(nome));
            await ate(() => document.getText() === FONTE);
            await inserir_no_comeco(document, "@ ção @");
            assert.ok(await document.save(), nome);
            assert.ok(fs.readFileSync(no_disco(nome)).equals(codificar("@ ção @" + FONTE)), nome);
        }
        assert.strictEqual(avisos.length, 2);
    });

    test("Ctrl+T, F12 e o renomear olham os fontes do pacote", async () => {
        const tela = "Formulários SGI/interface/I_Teste";
        gravar(`${tela}/rule.txt`, cp1252("@ não @ Funcao SomarDoPacote(); { }\r\n"));
        gravar(`${tela}/tables/USU_TTeste/rule.txt`, cp1252("@ é @ SomarDoPacote();\r\n"));
        gravar("ImpExp/SAEX90002/ExpProcBegin.txt", cp1252("Funcao Preparar(); { }\r\n"));
        gravar("ImpExp/SAEX90002/ExpProcEnd.txt", cp1252("@ ação @ Preparar();\r\n"));

        const procurar = () =>
            commands.executeCommand<vscode.SymbolInformation[]>("vscode.executeWorkspaceSymbolProvider", "SomarDoPacote");
        await ate(async () => (await procurar()).length);
        const achadas = (await procurar()).map((s) => `${relativo(s.location.uri)}:${s.location.range.start.character}`);
        assert.deepStrictEqual(achadas, [`${tela}/rule.txt:15`]);

        const usa = await workspace.openTextDocument(uri(`${tela}/tables/USU_TTeste/rule.txt`));
        const DEFINICAO = "vscode.executeDefinitionProvider";
        const links = await commands.executeCommand<vscode.LocationLink[]>(DEFINICAO, usa.uri, new vscode.Position(0, 7));
        assert.deepStrictEqual(links.map((l) => relativo(l.targetUri)), [`${tela}/rule.txt`]);

        const corpo = await workspace.openTextDocument(uri("ImpExp/SAEX90002/ExpProcBegin.txt"));
        const RENOMEAR = "vscode.executeDocumentRenameProvider";
        const onde = new vscode.Position(0, 8);
        const edicao = await commands.executeCommand<vscode.WorkspaceEdit>(RENOMEAR, corpo.uri, onde, "Iniciar");
        // * Como na caixa do F2: o VS Code salva em seguida (files.refactoring.autoSave), inclusive o que não estava aberto
        assert.ok(await workspace.applyEdit(edicao, { isRefactoring: true }));
        const no_arquivo = (nome: string) => fs.readFileSync(no_disco(`ImpExp/SAEX90002/${nome}`)).toString("latin1");
        await ate(() => no_arquivo("ExpProcEnd.txt").includes("Iniciar"));
        assert.strictEqual(no_arquivo("ExpProcEnd.txt"), "@ ação @ Iniciar();\r\n");
        assert.strictEqual(no_arquivo("ExpProcBegin.txt"), "Funcao Iniciar(); { }\r\n");
    });
});
