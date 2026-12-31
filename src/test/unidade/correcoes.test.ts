import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { aplicar, listar_correcoes } from "../../sintaxe/correcoes";
import { listar_problemas } from "../../sintaxe/problemas";
import { Regra } from "../../sintaxe/regras";

/* [título, texto corrigido] de cada correção do primeiro problema do fonte */
function correcoes(texto: string, regra?: Regra, eol = "\n"): [string, string][] {
    const arvore = analisar(texto);
    const [problema] = listar_problemas(texto, arvore, regra && { [regra]: true });
    assert.ok(problema, `nada sublinhado em ${texto}`);
    assert.strictEqual(problema.codigo, regra ?? "sintaxe", texto);
    return listar_correcoes(texto, arvore, problema, eol).map(({ titulo, trocas }) => [titulo, aplicar(texto, trocas)]);
}

const corrige = (texto: string, titulo: string, corrigido: string, regra?: Regra) =>
    assert.deepStrictEqual(correcoes(texto, regra)[0], [titulo, corrigido], texto);
const nao_corrige = (texto: string, regra?: Regra) => assert.deepStrictEqual(correcoes(texto, regra), [], texto);

suite("Correções da lâmpada: sintaxe (D3)", () => {
    test("acrescenta o sinal que falta, no lugar certo", () => {
        const PV = 'Acrescentar ";"';
        const FECHA = 'Acrescentar ")"';
        corrige("nX = 1 @ um @\nnY = 2;", PV, "nX = 1; @ um @\nnY = 2;");
        corrige("nX = 1 nY = 2;", PV, "nX = 1; nY = 2;");
        corrige("Funcao X()\n{ }", PV, "Funcao X();\n{ }");
        corrige("nX = (1 + 2;", FECHA, "nX = (1 + 2);");
        corrige("Somar(1, 2;", FECHA, "Somar(1, 2);");
        corrige("Cur_X.FecharCursor(;", FECHA, "Cur_X.FecharCursor();");
        corrige("Definir Funcao Somar(;", FECHA, "Definir Funcao Somar();");
        corrige("Somar(1 2);", 'Acrescentar ","', "Somar(1, 2);");
        corrige("nX = tY[1 + 2 = 3;", 'Acrescentar "]"', "nX = tY[1 + 2] = 3;");
        corrige("tY[1 = 3;", 'Acrescentar "]"', "tY[1] = 3;");
    });

    test("só oferece o que resolve", () => {
        nao_corrige("nX = Somar 1, 2);");
        nao_corrige("nX = ;");
        nao_corrige("Funcao X();\n{ nX = 1;\n");
        nao_corrige("nX = 1; 😀");
    });

    test('a "\\" do texto que continua: em todas as linhas de uma vez ou só nesta', () => {
        assert.deepStrictEqual(correcoes('C.SQL "SELECT A,\n  B  \n FROM T \\\n WHERE A = 1";'), [
            ['Acrescentar "\\" nas 2 linhas do texto', 'C.SQL "SELECT A, \\\n  B  \\\n FROM T \\\n WHERE A = 1";'],
            ['Acrescentar "\\" no fim da linha', 'C.SQL "SELECT A, \\\n  B  \n FROM T \\\n WHERE A = 1";'],
        ]);
        assert.deepStrictEqual(correcoes('C.SQL "SELECT A\r\n FROM T \\\r\n WHERE A = 1";'), [
            ['Acrescentar "\\" no fim da linha', 'C.SQL "SELECT A \\\r\n FROM T \\\r\n WHERE A = 1";'],
        ]);
    });

    test("fecha as aspas antes do que é do comando", () => {
        const ASPAS = "Fechar as aspas";
        corrige('aX = "abc;', ASPAS, 'aX = "abc";');
        corrige("aX = 'abc;\nnX = 1;", ASPAS, "aX = 'abc';\nnX = 1;");
        corrige('aX = "abc (x);', ASPAS, 'aX = "abc (x)";');
        corrige('Mensagem(Erro, "abc); @ aviso @', ASPAS, 'Mensagem(Erro, "abc"); @ aviso @');
        corrige('Se (aX = "abc) {\n nX = 1; }', ASPAS, 'Se (aX = "abc") {\n nX = 1; }');
        corrige('C.SQL "SELECT A \\\r\n FROM T  ;\r\nnX = 1;', ASPAS, 'C.SQL "SELECT A \\\r\n FROM T"  ;\r\nnX = 1;');
    });

    test("fecha o comentário no fim da linha em que ele começa", () => {
        corrige("nX = 1; /* total\r\nnY = 2;", 'Acrescentar "*/"', "nX = 1; /* total */\r\nnY = 2;");
        corrige("nX = 1; @ total  \nnY = 2;", 'Acrescentar "@"', "nX = 1; @ total @  \nnY = 2;", "comentarioSemFechar");
    });

    test("troca o que é de outra linguagem ou de outro bloco", () => {
        corrige("Se (nX = 1 And nY = 2) nZ = 1;", 'Trocar "And" por "E"', "Se (nX = 1 E nY = 2) nZ = 1;");
        corrige("Se (nX = 1)\n{ nZ = 1; Fim;", 'Trocar "Fim" por "}"', "Se (nX = 1)\n{ nZ = 1; };");
        corrige("Inicio nZ = 1; }", 'Trocar "}" por "Fim"', "Inicio nZ = 1; Fim");
    });

    test("nunca aumenta os erros, com o fonte cortado em qualquer ponto", () => {
        const fonte = 'Funcao X(Numero nA); { C.SQL "SELECT A \\\n FROM T"; Se ((nA = 1) E (tX[1].nB = "a")) nA = 2; } @ x @';
        for (let i = 0; i <= fonte.length; i++)
            for (const texto of [fonte.slice(0, i), fonte.slice(i), fonte.slice(0, i) + fonte.slice(i + 1)]) {
                const arvore = analisar(texto);
                for (const problema of listar_problemas(texto, arvore))
                    for (const { trocas } of listar_correcoes(texto, arvore, problema, "\n")) {
                        const depois = analisar(aplicar(texto, trocas)).erros.length;
                        const antes = arvore.erros.length;
                        assert.ok(problema.codigo === "sintaxe" ? depois < antes : depois <= antes, texto);
                    }
            }
    });
});

suite("Correções da lâmpada: avisos (D3)", () => {
    const CURSOR = 'Acrescentar "Definir Cursor C;"';
    const definir = (texto: string, corrigido: string) => corrige(texto, CURSOR, corrigido, "definirFaltando");

    test("caractere que não existe no Windows-1252: o equivalente, se houver", () => {
        corrige("@ a → b @", 'Trocar "→" por "->"', "@ a -> b @", "caractereInvalido");
        corrige('aX = "na\u0303o";', 'Trocar "a\u0303" por "ã"', 'aX = "não";', "caractereInvalido");
        corrige("@ nX\u200b @", "Tirar o caractere invisível", "@ nX @", "caractereInvalido");
        nao_corrige("@ 😀 @", "caractereInvalido");
    });

    test("coluna que não está no SELECT: a de nome parecido, se houver", () => {
        const com = (coluna: string) => `Definir Cursor C;\nC.SQL "SELECT CodEmp FROM T";\nnX = C.${coluna};`;
        corrige(com("CodEm"), 'Trocar "CodEm" por "CodEmp"', com("CodEmp"), "colunaForaDoSelect");
        nao_corrige(com("CodFil"), "colunaForaDoSelect");
    });

    test("nome parecido: troca em todos os lugares, com o do SQL", () => {
        corrige(
            'nCodMsg = 1;\nnX = nCodMg;\nExecSql "DELETE FROM T WHERE A = :nCodMg";',
            'Trocar "nCodMg" por "nCodMsg" nos 2 lugares',
            'nCodMsg = 1;\nnX = nCodMsg;\nExecSql "DELETE FROM T WHERE A = :nCodMsg";',
            "nomeParecido"
        );
        corrige(
            "IntParaAfa(1, aX);",
            'Trocar "IntParaAfa" por "IntParaAlfa"',
            "IntParaAlfa(1, aX);",
            "nomeParecido"
        );
        corrige(
            "Definir Cursor Cur_Pedido;\nCur_Pedid.AbrirCursor();",
            'Trocar "Cur_Pedid" por "Cur_Pedido"',
            "Definir Cursor Cur_Pedido;\nCur_Pedido.AbrirCursor();",
            "nomeParecido"
        );
    });

    test("o Definir entra depois dos que abrem o arquivo, com o comentário e a indentação deles", () => {
        definir(
            "@ regra @\n  Definir Alfa aX;\n  Definir Data dX; @ emissão @\n\n  C.AbrirCursor();",
            "@ regra @\n  Definir Alfa aX;\n  Definir Data dX; @ emissão @\n  Definir Cursor C;\n\n  C.AbrirCursor();"
        );
        definir("Definir Alfa aX; nX = 1;\nC.AbrirCursor();", "Definir Alfa aX;\nDefinir Cursor C;\nnX = 1;\nC.AbrirCursor();");
        definir("Definir Alfa aX; /* a\nb */ C.AbrirCursor();", "Definir Alfa aX;\nDefinir Cursor C;\n/* a\nb */ C.AbrirCursor();");
    });

    test("sem nenhum antes do uso, vai para o começo", () => {
        definir("@ regra @\nnX = 1;\nC.AbrirCursor();", "@ regra @\nDefinir Cursor C;\nnX = 1;\nC.AbrirCursor();");
        definir("C.AbrirCursor();\nDefinir Alfa aX;", "Definir Cursor C;\nC.AbrirCursor();\nDefinir Alfa aX;");
    });

    test("usado numa função, o Definir é dela", () => {
        definir(
            "Definir Alfa aX;\nFuncao F();\n{\n\tDefinir Numero nX;\n\tSe (nX = 1) {\n\t\tC.AbrirCursor();\n\t}\n}",
            "Definir Alfa aX;\nFuncao F();\n{\n\tDefinir Numero nX;\n\tDefinir Cursor C;\n\tSe (nX = 1) {\n\t\tC.AbrirCursor();\n\t}\n}"
        );
        definir("Funcao F();\n{\n    C.AbrirCursor();\n}", "Funcao F();\n{\n    Definir Cursor C;\n    C.AbrirCursor();\n}");
    });

    test("quebra de linha do arquivo", () => {
        const [[, corrigido]] = correcoes("Definir Alfa aX;\r\nC.AbrirCursor();", "definirFaltando", "\r\n");
        assert.strictEqual(corrigido, "Definir Alfa aX;\r\nDefinir Cursor C;\r\nC.AbrirCursor();");
    });

    test("os outros Definir, quando se sabe o tipo", () => {
        corrige('aMsg = "a";', 'Acrescentar "Definir Alfa aMsg;"', 'Definir Alfa aMsg;\naMsg = "a";', "textoSemDefinir");
        corrige("nX = nQtdPed;", 'Acrescentar "Definir Numero nQtdPed;"', "Definir Numero nQtdPed;\nnX = nQtdPed;", "variavelSemValor");
        corrige("Calcular();", 'Acrescentar "Definir Funcao Calcular();"', "Definir Funcao Calcular();\nCalcular();", "funcaoSemDefinir");
        nao_corrige("Calcular();\nCalcular(1);", "funcaoSemDefinir");
        nao_corrige("nX = vQtdPed;", "variavelSemValor");
    });

    test("corrigido, o aviso some", () => {
        for (const [texto, regra] of [
            ["nX = 1;\nC.AbrirCursor();", "definirFaltando"],
            ["nCodMsg = 1;\nnX = nCodMg;", "nomeParecido"],
            ["Calcular();", "funcaoSemDefinir"],
            ['aMsg = "a";', "textoSemDefinir"],
            ["nX = 1; @ a", "comentarioSemFechar"],
        ] as const) {
            const [[, corrigido]] = correcoes(texto, regra);
            const restam = listar_problemas(corrigido, analisar(corrigido), { [regra]: true });
            assert.ok(!restam.some((p) => p.codigo === regra), corrigido);
        }
    });
});
