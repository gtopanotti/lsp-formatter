import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

const SO = process.argv[2] ?? "";

const porta_livre = () =>
    new Promise<number>((ok, falhou) => {
        const servidor = net.createServer().on("error", falhou);
        servidor.listen(0, "127.0.0.1", () => {
            const { port } = servidor.address() as net.AddressInfo;
            servidor.close(() => ok(port));
        });
    });

/* O VS Code pode levar um pouco para soltar a pasta. Se ela ficar, não é um teste que caiu: só avisa. */
async function apagar(pasta: string) {
    for (let tentativa = 1; ; tentativa++)
        try {
            return fs.rmSync(pasta, { recursive: true, force: true });
        } catch (erro) {
            if (tentativa === 20) return console.warn(`Não deu para apagar ${pasta}: ${erro.message}`);
            await new Promise((r) => setTimeout(r, 250));
        }
}

/* Roda os testes num VS Code à parte (dados e extensões próprios em .vscode-test/), em duas janelas, uma depois da
 * outra: sem pasta aberta (unidade/ e suite/) e com uma pasta temporária (com_pasta/), porque abrir a primeira pasta
 * numa janela sem nenhuma reinicia a extensão e derruba o teste.
 * "node out/test/runTest.js lampada" roda só os arquivos com "lampada" no nome, para ir mais rápido ao mexer num deles.
 * VSCODE_EXECUTABLE: usa um VS Code já instalado (ex.: C:/Program Files/Microsoft VS Code/Code.exe)
 * em vez de baixar um. VSCODE_VERSION: versão a baixar (padrão: a estável mais recente). */
async function rodar(pastas: string[], argumentos: string[]): Promise<boolean> {
    const testes = pastas.length > 1 ? `{${pastas.join()}}` : pastas[0];
    const nomes = pastas.flatMap((pasta) => fs.readdirSync(path.join(__dirname, pasta)));
    if (!nomes.some((nome) => nome.endsWith(".test.js") && nome.includes(SO))) return true;
    try {
        // * Só este computador chega a ela; é por onde o foco.ts faz a janela agir como se tivesse o foco
        const porta = await porta_livre();
        await runTests({
            extensionDevelopmentPath: path.resolve(__dirname, "../../"),
            extensionTestsPath: path.resolve(__dirname, "./suite/index"),
            extensionTestsEnv: { ["LSP_TESTES"]: testes, ["LSP_SO"]: SO, ["LSP_PORTA"]: String(porta) },
            vscodeExecutablePath: process.env.VSCODE_EXECUTABLE || undefined,
            version: process.env.VSCODE_VERSION || undefined,
            launchArgs: [...argumentos, "--disable-extensions", `--remote-debugging-port=${porta}`],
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
        await rodar(["suite", "unidade"], []),
        await rodar(["com_pasta"], [espaco, "--disable-workspace-trust"]),
    ];
    await apagar(temporaria);
    if (passou.includes(false)) process.exit(1);
}

main();
