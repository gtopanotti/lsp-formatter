import * as assert from "assert";
import { Formatador, formatar } from "../../parsers/formatar";
import { analisar } from "../../sintaxe/analisar";
import { listar_avisos } from "../../sintaxe/avisos";
import { nivel_a_mais } from "../../sintaxe/margem";
import { SNIPPETS, expandir_snippet, montar_snippet } from "../../sintaxe/snippets";

const FORMATADORES: Formatador[] = ["atual", "novo"];
const NO_COMECO = { margem: "", nivel: "\t", tamanho_tab: 4 };

suite("Snippets (I3)", () => {
    test("código certo, sem aviso, e que os dois formatadores não mudam, em qualquer nível", () => {
        for (const snippet of SNIPPETS)
            for (const tamanho_tab of [2, 3, 4, 8])
                for (const margem of ["", "\t", "\t\t\t", "  ", "        "]) {
                    const nivel = nivel_a_mais(margem, tamanho_tab);
                    const texto = margem + expandir_snippet(montar_snippet(snippet, { margem, nivel, tamanho_tab }));
                    const caso = `${snippet.rotulo}, margem ${JSON.stringify(margem)}, tabulação ${tamanho_tab}`;
                    const arvore = analisar(texto);
                    assert.deepStrictEqual(arvore.erros, [], caso);
                    assert.deepStrictEqual(listar_avisos(texto, arvore), [], caso);
                    for (const formatador of FORMATADORES)
                        assert.strictEqual(
                            formatar(formatador, texto, "\n", tamanho_tab, { margem }).texto,
                            texto,
                            `${formatador}: ${caso}`
                        );
                }
    });

    /* Fora de um bloco, os formatadores indentam sempre com tabulação: a diferença para eles é só essa */
    test("com espaços, só a indentação é diferente", () => {
        for (const snippet of SNIPPETS) {
            const com_tab = expandir_snippet(montar_snippet(snippet, NO_COMECO));
            const com_espacos = expandir_snippet(montar_snippet(snippet, { ...NO_COMECO, nivel: "    " }));
            assert.ok(!com_espacos.includes("\t"));
            assert.strictEqual(com_espacos, com_tab.replace(/\t/g, "    "));
        }
    });

    test("os marcadores: em sequência, e cada um só repete os que se preenchem antes dele", () => {
        for (const snippet of SNIPPETS) {
            const montado = montar_snippet(snippet, NO_COMECO);
            const definidos = [...montado.matchAll(/\$\{(\d+):([^{}]*)\}/g)].map(([, n, padrao]) => ({ n: Number(n), padrao }));
            const numeros = definidos.map(({ n }) => n).filter((n) => n).sort();
            assert.deepStrictEqual(numeros, numeros.map((_, i) => i + 1), snippet.rotulo);
            for (const { n, padrao } of definidos)
                for (const [, repetido] of padrao.matchAll(/\$(\d+)/g))
                    assert.ok(Number(repetido) && (!n || Number(repetido) < n), `${snippet.rotulo}: ${padrao}`);
            assert.ok(!/\$/.test(expandir_snippet(montado)), snippet.rotulo);
        }
    });

    test("o nome digitado uma vez vale em todos os lugares", () => {
        for (const snippet of SNIPPETS.filter((s) => ["Cursor", "Funcao", "SQL_Criar"].includes(s.nome))) {
            const montado = montar_snippet(snippet, NO_COMECO);
            const [marcador, padrao] = /\$\{1:(\w+)\}/.exec(montado)!;
            const texto = expandir_snippet(montado.replace(marcador, "${1:E140NFV}"));
            assert.ok(texto.includes("E140NFV") && !texto.includes(padrao), texto);
        }
    });

    test("o rótulo começa pelo que se digita e não se repete", () => {
        for (const { nome, rotulo } of SNIPPETS) assert.ok(rotulo.startsWith(nome), rotulo);
        assert.strictEqual(new Set(SNIPPETS.map((s) => s.rotulo)).size, SNIPPETS.length);
    });
});
