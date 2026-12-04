import * as path from "path";
import { runTests } from "@vscode/test-electron";

/* Roda os testes num VS Code à parte (dados e extensões próprios em .vscode-test/).
 * VSCODE_EXECUTABLE: usa um VS Code já instalado (ex.: C:/Program Files/Microsoft VS Code/Code.exe)
 * em vez de baixar um. VSCODE_VERSION: versão a baixar (padrão: a estável mais recente). */
async function main() {
    try {
        await runTests({
            extensionDevelopmentPath: path.resolve(__dirname, "../../"),
            extensionTestsPath: path.resolve(__dirname, "./suite/index"),
            vscodeExecutablePath: process.env.VSCODE_EXECUTABLE || undefined,
            version: process.env.VSCODE_VERSION || undefined,
            launchArgs: ["--disable-extensions"],
        });
    } catch (err) {
        console.error("Falha ao rodar os testes", err);
        process.exit(1);
    }
}

main();
