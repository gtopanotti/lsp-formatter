import * as assert from "assert";
import { ArquivoDaPasta, ligar_a_funcao, renomear_nas_pastas } from "../../sintaxe/funcao_nas_pastas";

/* { "tela/acao.lsp": "Lancar();" }, a partir da pasta "raiz" */
function arquivos(textos: Record<string, string>): ArquivoDaPasta[] {
    return Object.entries(textos).map(([nome, texto]) => ({
        nome,
        pasta: ["raiz", ...nome.split("/").slice(0, -1)].join("/"),
        texto,
    }));
}

const CORPO = "Funcao Lancar(); { }";

suite("Função nas pastas: quem usa qual corpo (E7)", () => {
    const corpos = (textos: Record<string, string>) =>
        Object.fromEntries(
            ligar_a_funcao(arquivos(textos), "raiz", "LANCAR").map((l) => [l.arquivo.nome, l.corpos.map((c) => c.nome).join()])
        );

    test("vale o próprio arquivo; depois, a pasta dele e as de cima, a mais próxima primeiro", () => {
        assert.deepStrictEqual(
            corpos({
                "corpo.lsp": CORPO,
                "usa.lsp": "Lancar();",
                "tela/declara.lsp": "Definir Funcao lancar();",
                "tela/sub/usa.lsp": "lancar();",
                "outra/corpo.lsp": CORPO,
                "outra/sub/usa.lsp": "Lancar();",
                "outra/propria.lsp": CORPO + " Lancar();",
            }),
            {
                "corpo.lsp": "corpo.lsp",
                "usa.lsp": "corpo.lsp",
                "tela/declara.lsp": "corpo.lsp",
                "tela/sub/usa.lsp": "corpo.lsp",
                "outra/corpo.lsp": "outra/corpo.lsp",
                "outra/sub/usa.lsp": "outra/corpo.lsp,outra/propria.lsp",
                "outra/propria.lsp": "outra/propria.lsp",
            }
        );
    });

    test("com nome de nativa, só quem tem o Definir Funcao usa a do usuário", () => {
        const textos = { "corpo.lsp": "Funcao IntParaAlfa(); { }", "nativa.lsp": "IntParaAlfa();", "dela.lsp": "Definir Funcao IntParaAlfa();" };
        assert.deepStrictEqual(
            ligar_a_funcao(arquivos(textos), "raiz", "IntParaAlfa").map((l) => [l.arquivo.nome, l.corpos.length]),
            [["corpo.lsp", 1], ["nativa.lsp", 0], ["dela.lsp", 1]]
        );
    });

    test("fica de fora o nome em comentário, em texto, como variável e a pasta de outra tela sem corpo acima", () => {
        assert.deepStrictEqual(
            corpos({ "a.lsp": "@ Lancar(); @", "b.lsp": 'aX = "Lancar();";', "c.lsp": "Lancar = 1;", "t/corpo.lsp": CORPO, "u/usa.lsp": "Lancar();" }),
            { "t/corpo.lsp": "t/corpo.lsp", "u/usa.lsp": "" }
        );
    });
});

suite("Função nas pastas: renomear (E7)", () => {
    const renomear = (textos: Record<string, string>, corpo: string, novo: string) => {
        const lista = arquivos(textos);
        const lida = renomear_nas_pastas(lista, "raiz", lista.find((a) => a.nome === corpo)!, "Lancar", novo);
        if ("recusa" in lida) return lida.recusa;
        const mudam = lida.mudam.map(({ arquivo, ocorrencias }) => `${arquivo.nome}:${ocorrencias.length}`);
        return { mudam, usam: lida.em_duvida.usam.map((a) => a.nome) };
    };

    test("muda o corpo e todos os que chegam a ele", () => {
        const textos = {
            "usa.lsp": "Definir Funcao Lancar();\nLancar(); LANCAR();",
            "corpo.lsp": CORPO + " Lancar();",
            "tela/corpo.lsp": CORPO,
            "tela/usa.lsp": "Lancar();",
            "sub/usa.lsp": "Lancar();",
        };
        assert.deepStrictEqual(renomear(textos, "corpo.lsp", "Salvar"), {
            mudam: ["corpo.lsp:2", "usa.lsp:3", "sub/usa.lsp:1"],
            usam: [],
        });
        assert.deepStrictEqual(renomear(textos, "tela/corpo.lsp", "Salvar"), {
            mudam: ["tela/corpo.lsp:1", "tela/usa.lsp:1"],
            usam: [],
        });
    });

    test("dois corpos na mesma pasta: muda só o escolhido e diz quem ficou em dúvida", () => {
        const textos = { "a.lsp": CORPO, "b.lsp": CORPO, "usa.lsp": "Lancar();" };
        assert.deepStrictEqual(renomear(textos, "a.lsp", "Salvar"), { mudam: ["a.lsp:1"], usam: ["usa.lsp"] });
        assert.deepStrictEqual(renomear({ "a.lsp": CORPO, "b.lsp": CORPO }, "a.lsp", "Salvar"), { mudam: ["a.lsp:1"], usam: [] });
    });

    test("se um dos arquivos não pode mudar, nenhum muda, e a mensagem diz qual", () => {
        const com = (texto: string) => renomear({ "corpo.lsp": CORPO, "usa.lsp": texto }, "corpo.lsp", "Salvar");
        assert.match(String(com("Lancar();\nnX = ;")), /^Em "usa\.lsp": Corrija antes o erro de sintaxe da linha 2/);
        assert.match(String(com("Lancar();\nDefinir Alfa Salvar;")), /^Em "usa\.lsp": "Salvar" já é o nome de uma variável/);
        // * Com o motivo do próprio arquivo, sem o nome dele
        assert.match(String(renomear({ "corpo.lsp": CORPO }, "corpo.lsp", "1x")), /^"1x" não serve como nome/);
    });

    test("nome novo que já é função de outro arquivo é recusado se alguém confundiria as duas", () => {
        const base = { "corpo.lsp": CORPO, "usa.lsp": "Lancar();" };
        const recusa = /^"Salvar" já é uma função em "/;
        assert.match(String(renomear({ ...base, "outro.lsp": "Funcao Salvar(); { }" }, "corpo.lsp", "Salvar")), recusa);
        // * Quem chamava uma de fora da pasta passaria a chamar esta
        assert.match(String(renomear({ ...base, "sub/chama.lsp": "Salvar();" }, "corpo.lsp", "Salvar")), recusa);
        // * A que mora em outra pasta e ninguém daqui usa não atrapalha
        assert.deepStrictEqual(
            renomear({ ...base, "sub/corpo.lsp": "Funcao Salvar(); { }", "sub/chama.lsp": "Salvar();" }, "corpo.lsp", "Salvar"),
            { mudam: ["corpo.lsp:1", "usa.lsp:1"], usam: [] }
        );
    });
});
