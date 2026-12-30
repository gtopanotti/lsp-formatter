import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { Dobra, listar_dobras } from "../../sintaxe/dobras";

const ler = (texto: string) => listar_dobras(texto, analisar(texto));

/* "1-3 bloco": a linha 1 fica visível e a 2 e a 3 somem */
const dobras = (...linhas: string[]) =>
    ler(linhas.join("\n")).map((d) => `${d.inicio + 1}-${d.fim + 1} ${d.tipo}`);

/* Uma por linha, dentro do arquivo, com ao menos uma linha para esconder e sem se cruzar */
function conferir(lidas: Dobra[], texto: string) {
    const total = texto.split(/\r\n|\r|\n/).length;
    const abertas: Dobra[] = [];
    let anterior = -1;
    for (const d of lidas) {
        const onde = JSON.stringify([d, texto]);
        assert.ok(d.inicio > anterior, `fora de ordem ou na mesma linha: ${onde}`);
        assert.ok(d.fim > d.inicio && d.fim < total, `faixa inválida: ${onde}`);
        while (abertas.length && abertas[abertas.length - 1].fim < d.inicio) abertas.pop();
        if (abertas.length) assert.ok(d.fim <= abertas[abertas.length - 1].fim, `dobras cruzadas: ${onde}`);
        abertas.push(d);
        anterior = d.inicio;
    }
}

suite("Dobras: blocos", () => {
    test("começa no cabeçalho e deixa o fechamento visível, com chaves ou Inicio/Fim", () => {
        assert.deepStrictEqual(dobras("Se (nX = 1) {", "nY = 1;", "nZ = 2;", "}"), ["1-3 bloco"]);
        assert.deepStrictEqual(dobras("Se (nX = 1)", "Inicio", "nY = 1;", "FIM;"), ["1-3 bloco"]);
        assert.deepStrictEqual(dobras("Enquanto (nX = 1)", "", "{", "nY = 1;", "}"), ["1-4 bloco"]);
        assert.deepStrictEqual(dobras("Para (i = 0; i < 3; i++)", "{", "nY = 1;", "}"), ["1-3 bloco"]);
        assert.deepStrictEqual(dobras("Funcao Calcular();", "@ entrada: @", "Inicio", "nY = 1;", "Fim;"), ["1-4 bloco"]);
    });

    test("bloco solto começa nele mesmo", () => {
        assert.deepStrictEqual(dobras("nX = 1;", "{", "nY = 1;", "}"), ["2-3 bloco"]);
    });

    test("não depende da indentação", () => {
        const fonte = ["        Se (nX = 1)", "Inicio", "    Se (nY = 1) Inicio", "nZ = 1;", "  Fim;", "      Fim;"];
        assert.deepStrictEqual(dobras(...fonte), ["1-5 bloco", "3-4 bloco"]);
    });

    test("o Senao na linha do fechamento continua visível e tem a dobra dele", () => {
        const fonte = ["Se (nX = 1) {", "nY = 1;", "} Senao Se (nX = 2) {", "nY = 2;", "} Senao", "{", "nY = 3;", "}"];
        assert.deepStrictEqual(dobras(...fonte), ["1-2 bloco", "3-4 bloco", "5-7 bloco"]);
    });

    test("condição em várias linhas fica inteira visível", () => {
        assert.deepStrictEqual(dobras("Se ((nX = 1) E", "    (nY = 2))", "{", "nZ = 1;", "}"), ["2-4 bloco"]);
    });

    test("nada para esconder, nada para dobrar", () => {
        assert.deepStrictEqual(dobras("Se (nX = 1) { nY = 1; }", "Se (nX = 1)", "{ nY = 1; }", "Se (nX = 1)", "nY = 1;"), []);
    });

    test("duas na mesma linha: fica a de fora", () => {
        assert.deepStrictEqual(dobras("Funcao A(); { Se (nX = 1) {", "nY = 1;", "}", "}"), ["1-3 bloco"]);
    });

    test("campos de tabela", () => {
        const tabela = ["Definir Tabela tPos[4] = {", "Numero nPos;", "Alfa aNom[10];", "};"];
        assert.deepStrictEqual(dobras(...tabela), ["1-3 bloco"]);
        assert.deepStrictEqual(dobras("Definir Numero nX;", ...tabela), ["1-5 definir", "2-4 bloco"]);
    });
});

suite("Dobras: Definir", () => {
    test("Definir seguidos, com linha em branco e comentário no meio", () => {
        const fonte = ["Definir Alfa aX;", "Definir Numero nX; @ total @", "", "@ telas @", "Definir Funcao A();", "nX = 1;", "Definir Data dX;"];
        assert.deepStrictEqual(dobras(...fonte), ["1-5 definir"]);
    });

    test("dentro da função, sem juntar com os de fora", () => {
        const fonte = ["Definir Alfa aX;", "Funcao A();", "{", "Definir Alfa aY;", "Definir Alfa aZ;", "}"];
        assert.deepStrictEqual(dobras(...fonte), ["2-5 bloco", "4-5 definir"]);
    });

    test("um só, com os parâmetros em várias linhas", () => {
        assert.deepStrictEqual(dobras("Definir Funcao A(Numero pA,", "                 Numero pB);"), ["1-2 definir"]);
    });
});

suite("Dobras: SQL e comando em várias linhas", () => {
    test("Cursor.SQL, com e sem o ponto e vírgula, ExecSql e ExecSqlEx", () => {
        const sql = ["SELECT NOME \\", "  FROM CLIENTE \\", ' WHERE COD = :nX"'];
        assert.deepStrictEqual(dobras(`Cur.SQL "${sql[0]}`, sql[1], sql[2] + ";", "Cur.AbrirCursor();"), ["1-3 comando"]);
        assert.deepStrictEqual(dobras(`Cur.SQL "${sql[0]}`, sql[1], sql[2], "Cur.AbrirCursor();"), ["1-3 comando"]);
        assert.deepStrictEqual(dobras(`ExecSql "${sql[0]}`, sql[1], sql[2] + ";"), ["1-3 comando"]);
        assert.deepStrictEqual(dobras(`ExecSqlEx("${sql[0]}`, sql[1], sql[2] + ", nErro, aMsg);"), ["1-3 comando"]);
    });

    test("SQL montado em variável", () => {
        assert.deepStrictEqual(dobras('aSql = "SELECT NOME " +', '       "FROM CLIENTE";', "nX = 1;"), ["1-2 comando"]);
    });

    test("a última linha fica visível se tiver mais código", () => {
        const inicio = ['Cur.SQL "SELECT NOME \\', "FROM CLIENTE \\"];
        assert.deepStrictEqual(dobras(...inicio, 'WHERE COD = 1"; @ um @ /* dois */'), ["1-3 comando"]);
        assert.deepStrictEqual(dobras(...inicio, 'WHERE COD = 1"; Se (nX = 1) {', "nY = 1;", "}"), ["1-2 comando", "3-4 bloco"]);
        assert.deepStrictEqual(dobras("{", ...inicio, 'WHERE COD = 1"; }'), ["1-3 bloco", "2-3 comando"]);
    });
});

suite("Dobras: comentários", () => {
    test("/* */ de várias linhas, também no meio do código", () => {
        assert.deepStrictEqual(dobras("/* cabeçalho", "   da regra", "*/", "nX = 1; /* a", "b */"), ["1-3 comentario", "4-5 comentario"]);
        assert.deepStrictEqual(dobras("/* a", "b", "c */ nX = 1;"), ["1-2 comentario"]);
    });

    test("linhas seguidas só de comentário; a linha em branco e o código separam", () => {
        const fonte = ["@ a @", "@ b", "/* c */ @ d @", "", "@ e @", "@ f @", "nX = 1; @ g @", "@ h @", "@ i @ nY = 1;", "@ j @"];
        assert.deepStrictEqual(dobras(...fonte), ["1-3 comentario", "5-6 comentario"]);
    });

    test("pilha de @ encostada num /* */", () => {
        assert.deepStrictEqual(dobras("@ a @", "@ b @", "@ c @ /* d", "e */ @ f @", "@ g @", "@ h @"), [
            "1-2 comentario",
            "3-4 comentario",
            "5-6 comentario",
        ]);
    });

    test("dentro do bloco", () => {
        assert.deepStrictEqual(dobras("Se (nX = 1) {", "@ a @", "@ b @", "}"), ["1-3 bloco", "2-3 comentario"]);
        assert.deepStrictEqual(dobras("{", "/* a", "b */ }"), ["1-2 bloco"]);
    });
});

suite("Dobras: código pela metade", () => {
    test("bloco sem fechar vai até o último comando dele e não leva a função seguinte", () => {
        assert.deepStrictEqual(dobras("Se (nX = 1) {", "nY = 1;", "nZ = 1;", "", ""), ["1-3 bloco"]);
        const fonte = ["Funcao A();", "{", "Se (nX = 1) {", "nY = 1;", "}", "Funcao B();", "{", "nX = 1;", "}"];
        assert.deepStrictEqual(dobras(...fonte), ["1-5 bloco", "3-4 bloco", "6-8 bloco"]);
    });

    test("comentário sem fechar não leva as linhas em branco do fim", () => {
        assert.deepStrictEqual(dobras("nX = 1;", "/* a", "b", "", ""), ["2-3 comentario"]);
    });

    test("cortado em qualquer ponto, com qualquer quebra de linha, as faixas são válidas", () => {
        const fonte = [
            "/* a", "b */ @ c @", "@ d @", "Definir Alfa aX;", "Definir Tabela tX[2] =", "{", "Numero nA; };",
            "Funcao A(Numero p);", "Inicio", "  Se ((p = 1) E", "(p = 2)) /* e", "f */ {", 'Cur.SQL "SELECT X \\', 'WHERE Y = :p"; } Senao Inicio',
            "@ g @", "@ h @ /* i", "j */ Fim; aX = 'k' +", "'l'; Fim; { nX = 1;", "}",
        ];
        for (const quebra of ["\n", "\r\n", "\r"]) {
            const texto = fonte.join(quebra);
            for (let i = 0; i <= texto.length; i++)
                for (const parte of [texto.slice(0, i), texto.slice(i), texto.slice(0, i) + texto.slice(i + 9)])
                    conferir(ler(parte), parte);
        }
    });
});
