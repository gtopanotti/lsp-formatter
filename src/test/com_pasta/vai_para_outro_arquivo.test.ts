import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { BuscaDoCorpo } from "../../busca_do_corpo";
import { apagar, ate, chega_a, esperar } from "../apoio";

const { workspace, commands } = vscode;

/* Roda na janela com a pasta temporária "regras" aberta (ver runTest.ts), depois do procurar_funcao.test.ts, que
 * confere o que acontece sem nenhum arquivo LSP aberto */
suite("Função implementada em outro arquivo (E6)", () => {
    const raiz = workspace.workspaceFolders![0].uri.fsPath;
    const no_disco = (nome: string) => path.join(raiz, nome);
    const uri = (nome: string) => vscode.Uri.file(no_disco(nome));
    const token = () => new vscode.CancellationTokenSource().token;
    const criados = new Set<string>();

    /* O nome é a partir da pasta aberta; com "../", fica fora dela. Cada teste usa as suas pastas: o VS Code ainda tem na
     * memória, com o texto antigo, os documentos dos anteriores. */
    function gravar(nome: string, conteudo: string | Buffer) {
        fs.mkdirSync(path.dirname(no_disco(nome)), { recursive: true });
        fs.writeFileSync(no_disco(nome), conteudo);
        criados.add(nome.startsWith("../") ? nome.split("/").slice(0, 2).join("/") : nome.split("/")[0]);
    }

    /* "arquivo:linha:coluna" de cada destino do F12 na última vez em que o nome aparece no documento */
    async function destinos(documento: vscode.TextDocument, nome: string): Promise<string[]> {
        const offset = documento.getText().lastIndexOf(nome);
        assert.ok(offset >= 0, `não achei ${nome}`);
        const links = await commands.executeCommand<vscode.LocationLink[]>(
            "vscode.executeDefinitionProvider",
            documento.uri,
            documento.positionAt(offset + 1)
        );
        return links.map(({ targetUri, targetSelectionRange }) => {
            const { line, character } = targetSelectionRange!.start;
            return `${path.relative(raiz, targetUri.fsPath).replace(/\\/g, "/")}:${line}:${character}`;
        });
    }
    async function destinos_em(arquivo: string, nome: string): Promise<string[]> {
        return destinos(await workspace.openTextDocument(uri(arquivo)), nome);
    }

    async function editar(documento: vscode.TextDocument, texto: string) {
        const edicao = new vscode.WorkspaceEdit();
        edicao.replace(documento.uri, new vscode.Range(0, 0, documento.lineCount, 0), texto);
        assert.ok(await workspace.applyEdit(edicao));
    }

    async function descartar(documento: vscode.TextDocument) {
        await vscode.window.showTextDocument(documento);
        await commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    }

    teardown(async () => {
        await commands.executeCommand("workbench.action.closeAllEditors");
        for (const nome of criados) await apagar(no_disco(nome));
        criados.clear();
    });

    test("na mesma pasta, com ou sem o Definir Funcao, a partir da chamada e dele", async () => {
        gravar("tela/corpo.lspt", "nX = 1;\n  FUNCAO gravarPedido(Numero nPed);\n  { }");
        gravar("tela/usa.lsp", "Definir Funcao Gravar();\nGravarPedido(1);");
        gravar("tela/declara.lsp", "@ x @\nDefinir Funcao GravarPedido(Numero nPed);");
        assert.deepStrictEqual(await destinos_em("tela/usa.lsp", "GravarPedido"), ["tela/corpo.lspt:1:9"]);
        assert.deepStrictEqual(await destinos_em("tela/declara.lsp", "GravarPedido"), ["tela/corpo.lspt:1:9"]);
    });

    test("o F12 abre o outro arquivo com o cursor no nome, em UTF-8 e em cp1252", async () => {
        const CORPO = "@ ação @\r\n@ é @ Funcao Somar(Numero nA);\r\n{\r\n  nT = nA; @ ã @\r\n}\r\n";
        for (const [pasta, codificacao] of [["utf8", "utf8"], ["cp1252", "latin1"]] as const) {
            gravar(`${pasta}/corpo.lsp`, Buffer.from(CORPO, codificacao));
            gravar(`${pasta}/usa.lsp`, "@ não @ Somar(1);");
            const editor = await vscode.window.showTextDocument(uri(`${pasta}/usa.lsp`));
            editor.selection = new vscode.Selection(0, 10, 0, 10);
            await commands.executeCommand("editor.action.revealDefinition");
            const ativo = () => vscode.window.activeTextEditor!;
            await ate(() => ativo().document !== editor.document, "abrir o outro arquivo");
            const { document } = ativo();
            assert.strictEqual(document.fileName, no_disco(path.join(pasta, "corpo.lsp")));
            const no_cursor = ({ selection: { active } }: vscode.TextEditor) =>
                document.getText(new vscode.Range(active, active.translate(0, 5)));
            await chega_a(() => no_cursor(ativo()), "Somar");

            // * O trecho que o VS Code mostra ao passar o mouse com o Ctrl: a função inteira
            const [link] = await commands.executeCommand<vscode.LocationLink[]>(
                "vscode.executeDefinitionProvider",
                editor.document.uri,
                new vscode.Position(0, 10)
            );
            assert.strictEqual(editor.document.getText(link.originSelectionRange), "Somar");
            assert.match(document.getText(link.targetRange), /^Funcao Somar[^]*\}$/);
        }
    });

    test("nas pastas acima: vale a mais próxima, e a da própria tela vem antes", async () => {
        gravar("global.lsp", "Funcao Global(); { }\nFuncao Repetida(); { }");
        gravar("tela/interface.lsp", "\nFuncao Repetida(); { }");
        gravar("tela/tabela/acao.lsp", "Global(); Repetida();");
        assert.deepStrictEqual(await destinos_em("tela/tabela/acao.lsp", "Global"), ["global.lsp:0:7"]);
        assert.deepStrictEqual(await destinos_em("tela/tabela/acao.lsp", "Repetida"), ["tela/interface.lsp:1:7"]);
        gravar("tela/tabela/outra.lsp", "\n\nFuncao Repetida(); { }");
        assert.deepStrictEqual(await destinos_em("tela/tabela/acao.lsp", "Repetida"), ["tela/tabela/outra.lsp:2:7"]);
    });

    test("não vai para pasta de outra tela nem para subpasta: fica no Definir Funcao", async () => {
        gravar("outra_tela/interface.lsp", "Funcao DaOutra(); { }");
        gravar("esta_tela/sub/corpo.lsp", "Funcao DaOutra(); { }");
        gravar("esta_tela/acao.lsp", "nX = 1;\nDefinir Funcao DaOutra();\nDaOutra();\nSemNada();");
        assert.deepStrictEqual(await destinos_em("esta_tela/acao.lsp", "DaOutra"), ["esta_tela/acao.lsp:1:15"]);
        assert.deepStrictEqual(await destinos_em("esta_tela/acao.lsp", "SemNada"), []);
    });

    test("não passa da pasta aberta; arquivo de fora dela só procura na pasta dele", async () => {
        gravar("../fora.lsp", "Funcao DeFora(); { }");
        gravar("limite/acao.lsp", "Definir Funcao DeFora();\nDeFora();");
        gravar("na_raiz.lsp", "DeFora();");
        assert.deepStrictEqual(await destinos_em("limite/acao.lsp", "DeFora"), ["limite/acao.lsp:0:15"]);
        assert.deepStrictEqual(await destinos_em("na_raiz.lsp", "DeFora"), []);

        gravar("../avulsa/usa.lsp", "DeFora(); Vizinha();");
        gravar("../avulsa/corpo.lsp", "Funcao Vizinha(); { }");
        assert.deepStrictEqual(await destinos_em("../avulsa/usa.lsp", "DeFora"), []);
        assert.deepStrictEqual(await destinos_em("../avulsa/usa.lsp", "Vizinha"), ["../avulsa/corpo.lsp:0:7"]);
    });

    test("com duas pastas abertas, o limite é a que contém o arquivo", async () => {
        gravar("na_primeira.lsp", "Funcao Primeira(); { }");
        gravar("../segunda/corpo.lsp", "Funcao Segunda(); { }");
        gravar("../segunda/sub/usa.lsp", "Primeira(); Segunda();");
        gravar("../acima_das_duas.lsp", "Funcao Acima(); { }\nFuncao Primeira(); { }");
        const mudar = async (tirar: number, ...por: { uri: vscode.Uri }[]) => {
            const mudou = new Promise((r) => workspace.onDidChangeWorkspaceFolders(r));
            assert.ok(workspace.updateWorkspaceFolders(1, tirar, ...por));
            await mudou;
        };
        await mudar(0, { uri: uri("../segunda") });
        try {
            assert.deepStrictEqual(await destinos_em("../segunda/sub/usa.lsp", "Segunda"), ["../segunda/corpo.lsp:0:7"]);
            assert.deepStrictEqual(await destinos_em("../segunda/sub/usa.lsp", "Primeira"), []);
        } finally {
            await mudar(1);
        }
    });

    test("dois corpos na mesma pasta: os dois, na ordem da pasta", async () => {
        gravar("dois_corpos/a_interface.lsp", "Funcao AtualizarTotais(); { }");
        gravar("dois_corpos/b_interface.lsp", "\nFuncao AtualizarTotais(); { }\nFuncao AtualizarTotais(); { }");
        gravar("dois_corpos/acao.lsp", "Definir Funcao AtualizarTotais();\nAtualizarTotais();");
        gravar("dois_corpos/tabela/acao.lsp", "AtualizarTotais();");
        const OS_TRES = ["dois_corpos/a_interface.lsp:0:7", "dois_corpos/b_interface.lsp:1:7", "dois_corpos/b_interface.lsp:2:7"];
        assert.deepStrictEqual(await destinos_em("dois_corpos/acao.lsp", "AtualizarTotais"), OS_TRES);
        assert.deepStrictEqual(await destinos_em("dois_corpos/tabela/acao.lsp", "AtualizarTotais"), OS_TRES);
    });

    test("num arquivo aberto, vale o que ainda não foi salvo", async () => {
        gravar("aberto/corpo.lsp", "Funcao Antiga(); { }");
        gravar("aberto/usa.lsp", "Antiga(); Nova();");
        const corpo = await workspace.openTextDocument(uri("aberto/corpo.lsp"));
        await editar(corpo, "\n\nFuncao Nova(); { }");
        assert.deepStrictEqual(await destinos_em("aberto/usa.lsp", "Nova"), ["aberto/corpo.lsp:2:7"]);
        assert.deepStrictEqual(await destinos_em("aberto/usa.lsp", "Antiga"), []);
        await descartar(corpo);
    });

    test("documento ainda não salvo só procura nele mesmo", async () => {
        gravar("sem_salvar/corpo.lsp", "Funcao Gravar(); { }");
        const content = "Definir Funcao Gravar();\nGravar();\nLocal();\nFuncao Local(); { }";
        const sem_nome = await workspace.openTextDocument({ language: "lsp", content });
        const na_linha = async (nome: string) => (await destinos(sem_nome, nome)).map((d) => d.split(":").slice(-2).join(":"));
        assert.deepStrictEqual(await na_linha("Gravar"), ["0:15"]);
        assert.deepStrictEqual(await na_linha("Local"), ["3:7"]);

        // * Já com o nome e a pasta em que vai ser salvo
        const com_nome = await workspace.openTextDocument(uri("sem_salvar/novo.lsp").with({ scheme: "untitled" }));
        await editar(com_nome, "Gravar();");
        assert.deepStrictEqual(await destinos(com_nome, "Gravar"), []);
        await descartar(com_nome);
        await descartar(sem_nome);
    });

    test("nativa, variável, método e função com corpo no próprio arquivo não procuram fora", async () => {
        gravar("nao_procura/corpo.lsp", "Funcao Mensagem(); { }\nFuncao Total(); { }\nFuncao AbrirCursor(); { }\nFuncao Minha(); { }");
        const usos = "Mensagem(Erro, aX);\nTotal = 1;\nCur_X.AbrirCursor();\nFuncao Minha(); { }\nMinha();";
        gravar("nao_procura/usa.lsp", usos);
        for (const nome of ["Mensagem", "Total", "AbrirCursor"])
            assert.deepStrictEqual(await destinos_em("nao_procura/usa.lsp", nome), [], nome);
        assert.deepStrictEqual(await destinos_em("nao_procura/usa.lsp", "Minha"), ["nao_procura/usa.lsp:3:7"]);
    });

    test("não abre os arquivos lidos nem publica avisos deles; o que não dá para ler não impede o resto", async () => {
        gravar("avisos/com_erro.lsp", "Funcao ComErro(); { nX = ; }");
        gravar("avisos/pasta_com_nome_de_regra.lsp/x.txt", "");
        gravar("avisos/usa.lsp", "ComErro();");
        assert.deepStrictEqual(await destinos_em("avisos/usa.lsp", "ComErro"), ["avisos/com_erro.lsp:0:7"]);
        await esperar(700); // * Mais que o atraso do LSPDiagnostics
        assert.ok(!workspace.textDocuments.some((d) => d.fileName === no_disco("avisos/com_erro.lsp")));
        assert.deepStrictEqual(vscode.languages.getDiagnostics(uri("avisos/com_erro.lsp")), []);
    });

    test("hover e ajuda de parâmetros da função que só existe em outro arquivo", async () => {
        gravar("frete/interface.lsp", "@ calcula o frete @\nFuncao Frete(Numero nPeso, Numero End nVlr);\n{ }");
        gravar("frete/tabela/acao.lsp", "Frete(1, nV);");
        gravar("frete/declara.lsp", "Definir Funcao Frete(Numero nOutro);\nFrete(1);");
        const pedir = async <T>(comando: string, arquivo: string, linha: number, coluna: number) => {
            const documento = await workspace.openTextDocument(uri(arquivo));
            return commands.executeCommand<T>(comando, documento.uri, new vscode.Position(linha, coluna));
        };
        const hover = async (arquivo: string, linha: number) =>
            (await pedir<vscode.Hover[]>("vscode.executeHoverProvider", arquivo, linha, 2))
                .flatMap((h) => h.contents.map((c) => (c as vscode.MarkdownString).value))
                .join("\n");
        const daqui = path.join("..", "interface.lsp");
        const de_fora = await hover("frete/tabela/acao.lsp", 0);
        assert.match(de_fora, /@ calcula o frete @\nFrete\(Numero nPeso, Numero End nVlr\)/);
        assert.ok(de_fora.includes(`Implementada em \`${daqui}\``), de_fora);
        // * O que o próprio arquivo declara continua valendo
        assert.match(await hover("frete/declara.lsp", 1), /Frete\(Numero nOutro\)/);

        const AJUDA = "vscode.executeSignatureHelpProvider";
        const ajuda = await pedir<vscode.SignatureHelp>(AJUDA, "frete/tabela/acao.lsp", 0, 9);
        assert.deepStrictEqual([ajuda.signatures.length, ajuda.activeParameter], [1, 1]);
        assert.strictEqual(ajuda.signatures[0].label, "Frete(Numero nPeso, Numero End nVlr)");
        const documentacao = (ajuda.signatures[0].documentation as vscode.MarkdownString).value;
        assert.ok(documentacao.includes("@ calcula o frete @") && documentacao.includes(daqui), documentacao);
        const local = await pedir<vscode.SignatureHelp>(AJUDA, "frete/declara.lsp", 1, 6);
        assert.strictEqual(local.signatures[0].label, "Frete(Numero nOutro)");
    });

    test("cancelada, para sem ler o resto da pasta", async () => {
        for (let i = 0; i < 200; i++) gravar(`muitos/${i}.lsp`, `Funcao F${i}(); { }`);
        gravar("muitos/usa.lsp", "F7();");
        const documento = await workspace.openTextDocument(uri("muitos/usa.lsp"));
        const busca = new BuscaDoCorpo();
        try {
            const cancelamento = new vscode.CancellationTokenSource();
            const cancelada = busca.achar(documento, "f7", cancelamento.token);
            cancelamento.cancel();
            assert.deepStrictEqual(await cancelada, []);
            assert.strictEqual((await busca.achar(documento, "f7", token())).length, 1);
        } finally {
            busca.dispose();
        }
    });

    test("pasta lenta: o que foi lido serve para a busca seguinte, até ser salvo", async () => {
        const lidos: string[] = [];
        const textos = new Map([
            // * Com o "Definir" e sem chamar, os avisos de função que não existe e de função sem corpo não leem a pasta também
            ["/usa.lsp", "Definir Funcao Um(); Definir Funcao Dois();"],
            ["/um.lsp", "Funcao Um(); { }"],
            ["/dois.lsp", "Funcao Dois(); { }"],
        ]);
        const data = Date.now();
        const nada = () => undefined;
        const registro = workspace.registerFileSystemProvider("lenta", {
            onDidChangeFile: () => ({ dispose: nada }),
            watch: () => ({ dispose: nada }),
            stat: ({ path }) => {
                const texto = textos.get(path);
                if (texto === undefined && path !== "/") throw vscode.FileSystemError.FileNotFound(path);
                const type = texto === undefined ? vscode.FileType.Directory : vscode.FileType.File;
                return { type, ctime: data, mtime: data, size: texto?.length ?? 0 };
            },
            readDirectory: () => [...textos.keys()].map((nome) => [nome.slice(1), vscode.FileType.File]),
            readFile: async ({ path }) => {
                lidos.push(path);
                await esperar(600);
                return Buffer.from(textos.get(path)!);
            },
            writeFile: ({ path }, conteudo) => void textos.set(path, Buffer.from(conteudo).toString()),
            createDirectory: nada,
            delete: nada,
            rename: nada,
        });
        const busca = new BuscaDoCorpo();
        try {
            const documento = await workspace.openTextDocument(vscode.Uri.parse("lenta:/usa.lsp"));
            const achar = async (nome: string) => {
                lidos.length = 0;
                const achados = await busca.achar(documento, nome, token());
                return [achados.map(({ uri, destinos }) => `${uri.path}:${destinos[0].nome.inicio}`), [...lidos].sort()];
            };
            assert.deepStrictEqual(await achar("um"), [["/um.lsp:7"], ["/dois.lsp", "/um.lsp"]]);
            assert.deepStrictEqual(await achar("dois"), [["/dois.lsp:7"], []]);

            // * Salvo pelo VS Code e fechado: o que estava guardado não vale mais
            // * Como o usuário abre: com o openTextDocument, continuaria na memória depois de fechado
            await commands.executeCommand("vscode.open", vscode.Uri.parse("lenta:/um.lsp"));
            const um = vscode.window.activeTextEditor!.document;
            await editar(um, "nX = 1; Funcao Um(); { }");
            assert.ok(await um.save());
            await descartar(um);
            await ate(() => um.isClosed, "fechar o documento");
            assert.deepStrictEqual(await achar("um"), [["/um.lsp:15"], ["/um.lsp"]]);
        } finally {
            busca.dispose();
            registro.dispose();
        }
    });
});
