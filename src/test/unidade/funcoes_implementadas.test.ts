import * as assert from "assert";
import { decodificar } from "../../decodificar";
import { analisar } from "../../sintaxe/analisar";
import { filtro_da_busca, listar_funcoes_implementadas, quais_estao_implementadas } from "../../sintaxe/funcoes_implementadas";
import { Simbolo, listar_simbolos } from "../../sintaxe/simbolos";

suite("Funções implementadas (E5)", () => {
    const FONTE = [
        "Definir Funcao Calcular(Numero nA);",
        "@ Funcao Comentada(); @",
        'aTexto = "Funcao NoTexto(); { }";',
        "Se (nX = 1) { FUNCAO calcular(Numero nA); Inicio nB = nA; Fim; }",
        "/* 😀 */ funcao Emoji(); { Funcao Dentro(); { } }",
        "Funcao",
    ].join("\n");

    test("só as implementações, com linha e coluna", () => {
        assert.deepStrictEqual(listar_funcoes_implementadas(FONTE), [
            { nome: "calcular", linha: 3, coluna: 21 },
            { nome: "Emoji", linha: 4, coluna: 16 },
            { nome: "Dentro", linha: 4, coluna: 34 },
        ]);
        assert.deepStrictEqual(listar_funcoes_implementadas("nX = 1;"), []);
    });

    test("das procuradas, as que estão implementadas", () => {
        const quais = (...nomes: string[]) => quais_estao_implementadas(FONTE, new Set(nomes));
        assert.deepStrictEqual(quais("dentro", "comentada", "notexto", "calcular", "outra"), ["dentro", "calcular"]);
        assert.deepStrictEqual(quais("outra"), []);
        assert.deepStrictEqual(quais(), []);
    });

    test("quebras de linha do VS Code: CRLF, LF e CR", () => {
        const achadas = listar_funcoes_implementadas("nA = 1;\r\nFuncao A(); { }\rFuncao B(); { }\n\n Funcao C(); { }");
        assert.deepStrictEqual(achadas.map((f) => `${f.nome} ${f.linha}:${f.coluna}`), ["A 1:7", "B 2:7", "C 4:8"]);
    });

    test("as mesmas da estrutura do código, também com o fonte cortado em qualquer ponto", () => {
        const nomes = (simbolos: Simbolo[]): string[] =>
            simbolos.flatMap((s) => [...(s.tipo === "funcao" ? [s.nome] : []), ...nomes(s.filhos)]);
        for (let fim = 0; fim <= FONTE.length; fim++) {
            const texto = FONTE.slice(0, fim);
            const esperadas = nomes(listar_simbolos(texto, analisar(texto)));
            assert.deepStrictEqual(listar_funcoes_implementadas(texto).map((f) => f.nome), esperadas, texto);
        }
    });

    test("o filtro aceita as letras na ordem, sem diferenciar maiúsculas", () => {
        const serve = (digitado: string) => filtro_da_busca(digitado)("GravarPedidoÇ");
        for (const digitado of ["", "GravarPedidoÇ", "gravar", "pedido", "GP", "gvrpdd", "ç", "aaeoç"])
            assert.ok(serve(digitado), digitado);
        for (const digitado of ["pg", "gravarr", "gravarpedidoçç", "x"]) assert.ok(!serve(digitado), digitado);
        // * O que o VS Code ignora no texto digitado
        for (const digitado of ['"pedido"', "grav*ped", "gravar pedido", "#gravar", "gravar…"])
            assert.ok(serve(digitado), digitado);
    });

    test("UTF-8 com e sem BOM e, no que não é UTF-8, cp1252", () => {
        const TEXTO = "Funcao Atualização(); @ não @";
        assert.strictEqual(decodificar(Buffer.from(TEXTO, "utf8")), TEXTO);
        assert.strictEqual(decodificar(Buffer.from("\ufeff" + TEXTO, "utf8")), TEXTO);
        assert.strictEqual(decodificar(Buffer.from(TEXTO, "latin1")), TEXTO);
        assert.strictEqual(decodificar(new Uint8Array()), "");
        // * Um "�" gravado no arquivo é UTF-8 válido, e o resto dos acentos continua certo
        assert.strictEqual(decodificar(Buffer.from("�ção", "utf8")), "�ção");
    });
});
