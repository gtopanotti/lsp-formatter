import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

/* Roda os testes num VS Code à parte (dados e extensões próprios em .vscode-test/), em duas janelas, uma depois da
 * outra: sem pasta aberta (unidade/ e suite/) e com uma pasta temporária (com_pasta/), porque abrir a primeira pasta
 * numa janela sem nenhuma reinicia a extensão e derruba o teste.
 * VSCODE_EXECUTABLE: usa um VS Code já instalado (ex.: C:/Program Files/Microsoft VS Code/Code.exe)
 * em vez de baixar um. VSCODE_VERSION: versão a baixar (padrão: a estável mais recente). */
async function rodar(testes: string, argumentos: string[]): Promise<boolean> {
    try {
        await runTests({
            extensionDevelopmentPath: path.resolve(__dirname, "../../"),
            extensionTestsPath: path.resolve(__dirname, "./suite/index"),
            extensionTestsEnv: { ["LSP_TESTES"]: testes },
            vscodeExecutablePath: process.env.VSCODE_EXECUTABLE || undefined,
            version: process.env.VSCODE_VERSION || undefined,
            launchArgs: [...argumentos, "--disable-extensions"],
        });
        return true;
    } catch (err) {
        console.error(`Falha ao rodar os testes de ${testes}`, err);
        return false;
    }
}

async function main() {
    const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), "lsp-testes-"));
    const pasta = path.join(temporaria, "regras");
    const espaco = path.join(temporaria, "regras.code-workspace");
    fs.mkdirSync(pasta);
    // * Com um arquivo LSP na pasta desde o começo, a extensão tem de ativar sem que ele seja aberto
    fs.writeFileSync(path.join(pasta, "inicial.lsp"), "Funcao JaEstavaAqui();\n{\n}\n");
    fs.writeFileSync(espaco, JSON.stringify({ folders: [{ path: "regras" }] }));

    const passou = [
        await rodar("{suite,unidade}", []),
        await rodar("com_pasta", [espaco, "--disable-workspace-trust"]),
    ];
    fs.rmSync(temporaria, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (passou.includes(false)) process.exit(1);
}

main();
