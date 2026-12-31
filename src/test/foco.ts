import * as http from "http";
import * as vscode from "vscode";

/* A porta de depuração da janela de teste (ver runTest.ts) */
const PORTA = process.env.LSP_PORTA;

interface Alvo {
    type: string;
    webSocketDebuggerUrl: string;
}

const listar_alvos = () =>
    new Promise<Alvo[]>((ok, falhou) =>
        http
            .get({ host: "127.0.0.1", port: PORTA, path: "/json/list" }, (resposta) => {
                let texto = "";
                resposta.on("data", (pedaco) => (texto += pedaco));
                resposta.on("end", () => ok(JSON.parse(texto)));
            })
            .on("error", falhou)
    );

/* Faz a página do VS Code se comportar como se a janela tivesse sempre o foco do Windows, sem tirar o foco de quem está
 * usando o computador. Quando a janela perde o foco, o VS Code descarta em silêncio o que o teste digita, fecha a lista
 * de sugestões e a do Ctrl+T, e nada disso é defeito da extensão. É o mesmo recurso que o Playwright usa.
 *
 * Vale enquanto a conexão estiver aberta, ou seja, até a janela fechar. */
export async function emular_foco(): Promise<void> {
    try {
        // * Só a partir do Node 22, que é o do VS Code desde 2025
        const Conexao = globalThis["WebSocket"];
        if (!PORTA || !Conexao) throw new Error(PORTA ? "este VS Code não tem WebSocket" : "sem a porta de depuração");
        const pagina = (await listar_alvos()).find((a) => a.type === "page");
        const conexao = new Conexao(pagina.webSocketDebuggerUrl);
        await new Promise((ok, falhou) => {
            conexao.onopen = ok;
            conexao.onerror = () => falhou(new Error("a conexão falhou"));
        });
        const resposta = new Promise<{ error?: { message: string } }>((ok) => {
            conexao.onmessage = ({ data }) => ok(JSON.parse(data));
        });
        const params = { enabled: true };
        conexao.send(JSON.stringify({ id: 1, method: "Emulation.setFocusEmulationEnabled", params }));
        const { error } = await resposta;
        if (error) throw new Error(error.message);
    } catch (erro) {
        const foco = vscode.window.state.focused ? "tem" : "não tem";
        console.warn(`Sem emular o foco (${erro.message}): os testes de digitação dependem do foco, que a janela ${foco}.`);
    }
}
