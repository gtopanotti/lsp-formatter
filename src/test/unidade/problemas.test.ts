import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { listar_problemas } from "../../sintaxe/problemas";

const problemas = (texto: string) => listar_problemas(texto, analisar(texto));
const sublinhados = (texto: string) => problemas(texto).map((p) => texto.slice(p.inicio, p.fim));

suite("Problemas sublinhados", () => {
    test("o que falta sublinha a palavra ou o sinal logo antes", () => {
        assert.deepStrictEqual(sublinhados("nA = Somar(1, 2)\nnB = nÇao  @ x @\nnC = 3;"), [")", "nÇao"]);
        assert.deepStrictEqual(sublinhados("nX =   \r\nnY = 1;"), ["="]);
        assert.deepStrictEqual(sublinhados('Cur_X.SQL "SELECT A   \r\n FROM T";'), ["A"]);
    });

    test("no fim do arquivo, com ou sem linha em branco depois", () => {
        for (const fim of ["", "\n", "\r\n\r\n", "  @ fim @"]) assert.deepStrictEqual(sublinhados("nX = 10" + fim), ["10"]);
        assert.deepStrictEqual(sublinhados("Funcao X();\nInicio\n  nX = 1;\n"), ["Inicio"]);
    });

    test("o que tem várias linhas sublinha só a primeira", () => {
        assert.deepStrictEqual(sublinhados("nX = 1; /* abc\r\ndef\r\n"), ["/* abc"]);
        assert.deepStrictEqual(sublinhados('aX = "abc \\\r\ndef;\r\nnX = 1;'), ['"abc \\']);
    });

    test("sinal desconhecido, inclusive emoji", () => {
        assert.deepStrictEqual(problemas("nX = 1; 😀").map((p) => [p.mensagem, p.inicio, p.fim]), [
            ['"😀" não era esperado aqui', 8, 10],
        ]);
    });

    test("cortado em qualquer ponto: poucos avisos, dentro do texto e numa linha só", () => {
        const fonte = [
            "Definir Cursor Cur_X; Definir Tabela tX[2] = { Numero nA; Alfa aB; };",
            "Funcao Calcular(Numero pA, Numero End pB); Inicio",
            '  Cur_X.SQL "SELECT A, \\',
            '               B FROM T"; /* a',
            "  b */ Se ((pA = 1) E (Cur_X.Achou)) { pB = tX[pA].nA + 1; }",
            "Fim;",
        ].join("\r\n");
        for (let i = 0; i <= fonte.length; i++)
            for (const texto of [fonte.slice(0, i), fonte.slice(i), fonte.slice(0, i) + fonte.slice(i + 5)]) {
                const achados = problemas(texto);
                assert.ok(achados.length <= 5, `${achados.length} avisos com o corte em ${i}`);
                for (const { inicio, fim } of achados) {
                    assert.ok(inicio >= 0 && fim <= texto.length && inicio < fim, `corte em ${i}`);
                    assert.ok(!/[\r\n]/.test(texto.slice(inicio, fim)), `corte em ${i}`);
                }
            }
    });
});
