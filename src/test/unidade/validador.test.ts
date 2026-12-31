import * as assert from "assert";
import { conferir_divergencias } from "../../parsers/Validador";

/* Os caracteres casados, como texto: tem de ser o original sem o que a formatação pode tirar ou pôr */
function aceita(original: string, formatado: string) {
    const casados = conferir_divergencias(original, formatado);
    for (const [ori, fmt] of casados) assert.strictEqual(original[ori].toUpperCase(), formatado[fmt].toUpperCase());
    for (let i = 1; i < casados.length; i++)
        assert.ok(casados[i][0] > casados[i - 1][0] && casados[i][1] > casados[i - 1][1], "fora de ordem");
    return casados.map(([ori]) => original[ori]).join("");
}
const recusa = (original: string, formatado: string, mensagem = /\(\d+:\d+\)$/) =>
    assert.throws(() => conferir_divergencias(original, formatado), mensagem, `${original} -> ${formatado}`);

suite("Validador do formatador atual: o que ele aceita", () => {
    test("espaço e maiúsculas, com os offsets de cada caractere nos dois textos", () => {
        assert.deepStrictEqual(conferir_divergencias(" se(a)", "Se(a)\n"), [[1, 0], [2, 1], [3, 2], [4, 3], [5, 4]]);
        assert.strictEqual(aceita("definir alfa aX;\r\nnX=1;", "Definir Alfa aX;\nnX = 1;"), "definiralfaaX;nX=1;");
        assert.deepStrictEqual(conferir_divergencias("  \n", ""), []);
    });

    test("o ; a mais depois do Fim, do AbrirCursor() e no fim do arquivo, que fica fora dos casados", () => {
        assert.strictEqual(aceita("Inicio Fim nX = 1;", "Inicio\nFim;\nnX = 1;"), "InicioFimnX=1;");
        assert.strictEqual(aceita("Cur.AbrirCursor() nX = 1;", "Cur.AbrirCursor();\nnX = 1;"), "Cur.AbrirCursor()nX=1;");
        assert.strictEqual(aceita("nX = 1", "nX = 1;"), "nX=1");
    });

    test("os parênteses dobrados a menos", () => {
        assert.strictEqual(aceita("Se (((nX = 1))) nY = 2;", "Se(nX = 1)\n\tnY = 2;"), "Se(nX=1)nY=2;");
    });

    test("a \\ no fim das linhas de um texto, em qualquer coluna", () => {
        assert.strictEqual(aceita('aX = "a \\\n b";', 'aX = "a      \\\n b";'), 'aX="ab";');
        assert.strictEqual(aceita('aX = "a \n b";', 'aX = "a \\\n b";'), 'aX="ab";');
    });
});

suite("Validador do formatador atual: o que ele recusa", () => {
    test("caractere trocado, a menos ou a mais, com o lugar no original", () => {
        recusa("nX = 1;\nnY = 2;", "nX = 1;\nnY = 3;", /^Error: Divergencia \| Erro no caractere "2" \(2:5\)$/);
        recusa("nX = 1; nY = 2;", "nX = 1;", /^Error: Um arquivo terminou antes do outro \| Erro no caractere "n" \(1:8\)$/);
        recusa("nX = 1;", "nX = 1; nY = 2;", /^Error: Um arquivo terminou antes do outro/);
        recusa("", "nX", /^Error: Um arquivo terminou antes do outro/);
    });

    test("comandos fora de ordem ou repetidos", () => {
        recusa("nX = 1; nY = 2;", "nY = 2; nX = 1;");
        recusa("nX = 1;", "nX = 1; nX = 1;");
    });

    test("; a mais em outro lugar", () => {
        recusa("nX = 1 nY = 2;", "nX = 1; nY = 2;");
        recusa("Cur.FecharCursor() nX = 1;", "Cur.FecharCursor(); nX = 1;");
    });

    test("parêntese a mais, ou só o de fechar a menos", () => {
        recusa("(nX)", "((nX))");
        recusa("nX)", "nX");
    });

    test("parêntese que some de um texto ou de um comentário", () => {
        recusa('aX = "(a)";', 'aX = "a";');
        recusa("@ (a) @ nX = 1;", "@ a @ nX = 1;");
        recusa("/* (a) */ nX = 1;", "/* a */ nX = 1;");
    });

    test("comentário @ sem fechar acaba na linha dele: o parêntese de baixo já é código", () => {
        aceita("@ aberto\n((nX));", "@ aberto\n(nX);");
        recusa("@ (aberto\nnX;", "@ aberto\nnX;");
    });
});

/* É por isto que o formatador novo tem outra trava, por tokens (conferir.test.ts) */
suite("Validador do formatador atual: defeitos conhecidos", () => {
    test("defeito conhecido: aceita palavras coladas, no código e no SQL", () => {
        aceita("VaPara Fim_Regra;", "VaParaFim_Regra;");
        aceita('ExecSql "delete from T";', 'ExecSql "deletefromT";');
    });

    test("defeito conhecido: aceita comando que entra num comentário @ sem fechar", () => {
        aceita("@ aberto\nnX = 1;", "@ aberto nX = 1;");
    });

    test("defeito conhecido: aceita texto com outro espaço, outra maiúscula ou sem a \\ dele", () => {
        aceita('aX = "a  b";', 'aX = "ab";');
        aceita('aX = "Sim";', 'aX = "SIM";');
        aceita('aX = "c:\\temp";', 'aX = "c:temp";');
    });

    test("defeito conhecido: aceita os parênteses que mudam a conta, ou só o de abrir a menos", () => {
        aceita("nX = (nA + 1) * 2;", "nX = nA + 1 * 2;");
        aceita("nX = (nA;", "nX = nA;");
    });

    test("defeito conhecido: aceita qualquer caractere a mais depois do AbrirCursor(), e vários ; no fim", () => {
        aceita("Cur.AbrirCursor() nX = 1;", "Cur.AbrirCursor()Z nX = 1;");
        aceita("nX = 1", "nX = 1;;;");
    });

    test('defeito conhecido: depois de um texto com "\\"", recusa o que devia aceitar', () => {
        aceita('aX = "a"; nY = ((1));', 'aX = "a"; nY = (1);');
        recusa('aX = "\\""; nY = ((1));', 'aX = "\\""; nY = (1);');
    });
});
