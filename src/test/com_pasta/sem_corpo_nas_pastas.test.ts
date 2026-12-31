import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { apagar, ate, esperar } from "../apoio";

const { workspace, commands } = vscode;

/* Roda na janela com a pasta temporária "regras" aberta (ver runTest.ts), depois do procurar_funcao.test.ts, que
 * confere o que acontece sem nenhum arquivo LSP aberto */
suite("Aviso de função que não está em lugar nenhum (D4)", () => {
    const raiz = workspace.workspaceFolders![0].uri.fsPath;
    const no_disco = (nome: string) => path.join(raiz, nome);
    const criados = new Set<string>();

    /* Cada teste usa a sua pasta: o VS Code ainda tem na memória, com o texto antigo, os documentos dos anteriores */
    function gravar(nome: string, conteudo: string) {
        fs.mkdirSync(path.dirname(no_disco(nome)), { recursive: true });
        fs.writeFileSync(no_disco(nome), conteudo);
        criados.add(nome.split("/")[0]);
    }

    /* Como o usuário abre: com o openTextDocument, continuaria na memória depois de fechado */
    async function abrir(nome: string): Promise<vscode.TextDocument> {
        await commands.executeCommand("vscode.open", vscode.Uri.file(no_disco(nome)), { preview: false });
        return vscode.window.activeTextEditor!.document;
    }

    async function trocar(documento: vscode.TextDocument, texto: string) {
        const edicao = new vscode.WorkspaceEdit();
        edicao.replace(documento.uri, new vscode.Range(0, 0, documento.lineCount, 0), texto);
        assert.ok(await workspace.applyEdit(edicao));
    }

    /* "regra nome" de cada aviso */
    const avisos = ({ uri, getText }: vscode.TextDocument) =>
        vscode.languages.getDiagnostics(uri).map((d) => `${d.code} ${getText(d.range)}`);
    const ficar = (documento: vscode.TextDocument, ...esperados: string[]) =>
        ate(() => String(avisos(documento)) === String(esperados), `os avisos ficarem [${esperados}]`);

    teardown(async () => {
        await commands.executeCommand("workbench.action.closeAllEditors");
        for (const nome of criados) await apagar(no_disco(nome));
        criados.clear();
    });

    test("só a que não está na pasta nem nas de cima, uma vez", async () => {
        gravar("d4_pastas/global.lsp", "FUNCAO daGlobal(); { }");
        gravar("d4_pastas/tela/interface.lsp", "Funcao DaTela(); { }");
        gravar("d4_pastas/outra_tela/interface.lsp", "Funcao DeOutraTela(); { }");
        gravar(
            "d4_pastas/tela/acao.lsp",
            "Definir Funcao Declarada();\nDefinir Funcao DaGlobal();\nDeclarada();\nDaGlobal();\nDaTela();\nDeOutraTela();\nNaoExiste();\nNaoExiste();"
        );
        const documento = await abrir("d4_pastas/tela/acao.lsp");
        await ficar(
            documento,
            "funcaoSemCorpo Declarada",
            "funcaoSemDefinir DeOutraTela",
            "funcaoSemDefinir NaoExiste"
        );
    });

    test("com nome parecido, também só acusa se ela não existir em outro arquivo", async () => {
        gravar("d4_parecido/corpo.lsp", "Funcao GravarPedidos(); { }");
        gravar("d4_parecido/usa.lsp", "Funcao GravarPedido(); { }\nFuncao SomarItens(); { }\nGravarPedidos();\nSomarIten();");
        const documento = await abrir("d4_parecido/usa.lsp");
        await ficar(documento, "nomeParecido SomarIten");
    });

    test("salvar o outro arquivo com a função tira o aviso daqui, e sem ela, põe", async () => {
        gravar("d4_salvar/corpo.lsp", "nX = 1;");
        gravar("d4_salvar/usa.lsp", "DoOutro();");
        const usa = await abrir("d4_salvar/usa.lsp");
        await ficar(usa, "funcaoSemDefinir DoOutro");
        const corpo = await abrir("d4_salvar/corpo.lsp");
        await trocar(corpo, "Funcao DoOutro(); { }");
        assert.ok(await corpo.save());
        await ficar(usa);
        await trocar(corpo, "nX = 1;");
        assert.ok(await corpo.save());
        await ficar(usa, "funcaoSemDefinir DoOutro");
    });

    test("enquanto se digita, o aviso não some e volta", async () => {
        gravar("d4_digitar/usa.lsp", "NaoExiste();");
        const documento = await abrir("d4_digitar/usa.lsp");
        await ficar(documento, "funcaoSemDefinir NaoExiste");
        const vistos = new Set<string>();
        const ouvinte = vscode.languages.onDidChangeDiagnostics((e) => {
            if (e.uris.some((u) => u.toString() === documento.uri.toString())) vistos.add(String(avisos(documento)));
        });
        try {
            await trocar(documento, "nX = 1;\nNaoExiste();\nNemEsta();");
            await ficar(documento, "funcaoSemDefinir NaoExiste", "funcaoSemDefinir NemEsta");
        } finally {
            ouvinte.dispose();
        }
        assert.ok(!vistos.has(""), "o aviso sumiu no meio");
        await trocar(documento, "nX = 1;");
        await ficar(documento);
        await commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    });

    test("fechado durante a procura, nada é publicado", async () => {
        for (let i = 0; i < 200; i++) gravar(`d4_fechar/${i}.lsp`, `Funcao F${i}(); { NaoExiste(); }`);
        gravar("d4_fechar/usa.lsp", "NaoExiste();");
        const documento = await abrir("d4_fechar/usa.lsp");
        await commands.executeCommand("workbench.action.closeActiveEditor");
        await ate(() => documento.isClosed, "fechar o documento");
        await esperar(500);
        assert.deepStrictEqual(vscode.languages.getDiagnostics(documento.uri), []);
    });

    test("no que ainda não tem arquivo, não há onde procurar: não acusa", async () => {
        const documento = await workspace.openTextDocument({ language: "lsp", content: "NaoExiste();\nIntParaAfa(1, aX);" });
        await ficar(documento, "nomeParecido IntParaAfa");
        await esperar(300);
        assert.deepStrictEqual(avisos(documento), ["nomeParecido IntParaAfa"]);
    });
});
