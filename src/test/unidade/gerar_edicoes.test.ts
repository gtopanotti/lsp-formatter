import * as assert from "assert";
import { conferir_divergencias } from "../../parsers/Validador";
import { Edicao, gerar_edicoes, mover_offset } from "../../parsers/gerar_edicoes";

const edicoes_de = (original: string, formatado: string) =>
    gerar_edicoes(original, formatado, conferir_divergencias(original, formatado));

/* As edições aplicadas ao original, como o VS Code faz */
function aplicar(original: string, edicoes: Edicao[]) {
    let resultado = "";
    let pos = 0;
    for (const { inicio, fim, texto } of edicoes) {
        assert.ok(inicio >= pos && fim >= inicio, "fora de ordem ou sobreposta");
        resultado += original.slice(pos, inicio) + texto;
        pos = fim;
    }
    return resultado + original.slice(pos);
}

/* O cursor é a "|": onde ela vai parar no texto formatado */
function cursor(original: string, formatado: string) {
    const offset = original.indexOf("|");
    const texto = original.replace("|", "");
    const novo = mover_offset(edicoes_de(texto, formatado), offset);
    return formatado.slice(0, novo) + "|" + formatado.slice(novo);
}

suite("Edições da formatação", () => {
    test("nada muda, nenhuma edição", () => {
        assert.deepStrictEqual(edicoes_de("nX = 1;\n", "nX = 1;\n"), []);
        assert.deepStrictEqual(edicoes_de("", ""), []);
    });

    test("uma edição por diferença, só no espaço que mudou", () => {
        assert.deepStrictEqual(edicoes_de("nX=1;\n  nY = 2;", "nX = 1;\nnY = 2;"), [
            { inicio: 2, fim: 2, texto: " " },
            { inicio: 3, fim: 3, texto: " " },
            { inicio: 5, fim: 8, texto: "\n" },
        ]);
    });

    test("a letra que troca de caixa é uma edição só dela, separada do espaço ao lado", () => {
        assert.deepStrictEqual(edicoes_de("nX;  fim", "nX;\nFim;"), [
            { inicio: 3, fim: 5, texto: "\n" },
            { inicio: 5, fim: 6, texto: "F" },
            { inicio: 8, fim: 8, texto: ";" },
        ]);
    });

    test("no começo e no fim do texto", () => {
        assert.deepStrictEqual(edicoes_de("\n\n nX;  \n", "nX;"), [
            { inicio: 0, fim: 3, texto: "" },
            { inicio: 6, fim: 9, texto: "" },
        ]);
        assert.deepStrictEqual(edicoes_de(" \n", ""), [{ inicio: 0, fim: 2, texto: "" }]);
    });

    test("parênteses e ; que só existem em um dos lados entram na edição", () => {
        assert.deepStrictEqual(edicoes_de("Se((nX))Fim nY;", "Se(nX)\nFim;\nnY;"), [
            { inicio: 3, fim: 4, texto: "" },
            { inicio: 6, fim: 7, texto: "" },
            { inicio: 8, fim: 8, texto: "\n" },
            { inicio: 11, fim: 12, texto: ";\n" },
        ]);
    });

    test("CRLF nunca é cortado ao meio", () => {
        const original = "nX=1;\r\n\r\n\r\n\r\n  nY=2;\r\n";
        const formatado = "nX = 1;\r\n\r\nnY = 2;";
        const edicoes = edicoes_de(original, formatado);
        assert.strictEqual(aplicar(original, edicoes), formatado);
        for (const { inicio, fim } of edicoes)
            for (const p of [inicio, fim]) assert.ok(original.slice(p - 1, p + 1) !== "\r\n", `corta em ${p}`);
    });

    test("aplicadas ao original, dão o formatado", () => {
        for (const [original, formatado] of [
            ["se((nX=1))inicio nY=2;fim", "Se(nX = 1)\nInicio\n\tnY = 2;\nFim;"],
            ['aX="a \\\n b";@ c @', 'aX = "a    \\\n b"; @ c @'],
            ["Cur.AbrirCursor() nX=1", "Cur.AbrirCursor();\nnX = 1;"],
        ])
            assert.strictEqual(aplicar(original, edicoes_de(original, formatado)), formatado);
    });
});

suite("Cursor depois da formatação (mover_offset)", () => {
    test("sem edições, ou antes da primeira, fica onde está", () => {
        assert.strictEqual(mover_offset([], 7), 7);
        assert.strictEqual(cursor("n|X=1;", "nX = 1;"), "n|X = 1;");
        assert.strictEqual(cursor("|nX=1;", "nX = 1;"), "|nX = 1;");
    });

    test("anda com o caractere que está ao lado", () => {
        assert.strictEqual(cursor("nX=1;nY=|2;", "nX = 1;\nnY = 2;"), "nX = 1;\nnY = |2;");
        assert.strictEqual(cursor("nX=1;nY=2;|", "nX = 1;\nnY = 2;"), "nX = 1;\nnY = 2;|");
    });

    test("onde só entra texto, vai para depois dele, junto do caractere seguinte", () => {
        assert.strictEqual(cursor("nX=1;|nY=2;", "nX = 1;\nnY = 2;"), "nX = 1;\n|nY = 2;");
    });

    test("no espaço trocado: no começo fica com o caractere de trás, no meio e no fim vai com o da frente", () => {
        const formatado = "nX;\n\tnY;";
        assert.strictEqual(cursor("nX;|    nY;", formatado), "nX;|\n\tnY;");
        assert.strictEqual(cursor("nX;  |  nY;", formatado), "nX;\n\t|nY;");
        assert.strictEqual(cursor("nX;    |nY;", formatado), "nX;\n\t|nY;");
    });

    test("no meio de uma palavra que troca de caixa, continua no meio dela", () => {
        const formatado = "nX;\nFIM;";
        assert.strictEqual(cursor("nX;  f|im", formatado), "nX;\nF|IM;");
        assert.strictEqual(cursor("nX;  fi|m", formatado), "nX;\nFI|M;");
        assert.strictEqual(cursor("nX;  |fim", formatado), "nX;\n|FIM;");
    });

    test("no espaço que some", () => {
        assert.strictEqual(cursor("  |  nX;", "nX;"), "|nX;");
        assert.strictEqual(cursor("nX;  |\n", "nX;"), "nX;|");
    });
});
