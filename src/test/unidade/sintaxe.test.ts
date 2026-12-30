import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { Comando, e_no, imprimir_original, percorrer } from "../../sintaxe/arvore";
import { Simbolo, listar_simbolos } from "../../sintaxe/simbolos";
import { tabelas_do_from } from "../../sintaxe/tabelas_do_from";
import { ler_tokens } from "../../sintaxe/tokens";

/* Não usam o vscode: rodam com "npm run test:unidade", sem abrir janela, e também no "npm test" */

const FONTE = [
    "/* cabeçalho",
    "   da regra */",
    "Definir Alfa aNome[10];   @ nome @",
    "Definir Numero nX; Definir Cursor Cur_Cli;",
    "Definir Tabela tPos[4] = { Numero nPos; };",
    "Definir interno.com.empresa.Gravar wsCli;",
    "Definir Funcao Calcular(Numero pVal);",
    "",
    'Cur_Cli.SQL "SELECT CLIENTE.NOME \\',
    '               FROM CLIENTE, CIDADE \\ ',
    '              WHERE CLIENTE.COD = :nX"',
    "Cur_Cli.AbrirCursor();",
    "Se ((nX=-1) E (Cur_Cli.Achou)) Inicio",
    '  aNome = "a \\"b\\" @ c" + Cur_Cli.Nome; nX++;',
    "Fim Senao Se (nX > 2) nX = tPos[nX + 1].nPos; Senao { VaPara FimRegra; };",
    "Para (nX = 0; nX < 3; nX++) Calcular(nX * -1);",
    "FimRegra:",
    "",
    "Funcao Calcular(Numero pVal);",
    "Inicio",
    "  Definir Data dHoje;",
    "  Enquanto (nX <> 0) { nX = nX - 1; Pare; }",
    "Fim;",
    "@ fim @",
].join("\r\n");

const tipos = (comandos: Comando[]) => comandos.map((c) => c.tipo);
const mensagens = (texto: string) => analisar(texto).erros.map((e) => e.mensagem);

suite("Tokens", () => {
    const lidos = (texto: string) => ler_tokens(texto).map((t) => t.texto);

    test("separa o sinal negativo do operador anterior", () => {
        assert.deepStrictEqual(lidos("nX=-1"), ["nX", "=", "-", "1", ""]);
        assert.deepStrictEqual(lidos("nX>-1"), ["nX", ">", "-", "1", ""]);
        assert.deepStrictEqual(lidos("nX<>1 nY++"), ["nX", "<>", "1", "nY", "++", ""]);
    });

    test("comentários e espaço ficam presos ao token seguinte", () => {
        const [nome] = ler_tokens(" @ a @\n/* b\n */ nX");
        assert.deepStrictEqual(nome.antes.map((e) => e.texto), [" ", "@ a @", "\n", "/* b\n */", " "]);
    });

    test("aspas sem fechar acabam no fim da linha; com a barra, seguem na outra", () => {
        assert.deepStrictEqual(lidos('aX = "abc\r\nnY'), ["aX", "=", '"abc', "nY", ""]);
        assert.deepStrictEqual(lidos('"a \\  \r\nb"'), ['"a \\  \r\nb"', ""]);
        assert.deepStrictEqual(lidos('"a \\ @ok@\nb"'), ['"a \\ @ok@\nb"', ""]);
    });
});

suite("Árvore", () => {
    test("lê sem erro e devolve o texto original", () => {
        const { programa, erros } = analisar(FONTE);
        assert.deepStrictEqual(erros, []);
        assert.strictEqual(imprimir_original(programa), FONTE);
    });

    test("cortada em qualquer ponto, ainda devolve o texto original", () => {
        for (let i = 0; i <= FONTE.length; i++)
            for (const texto of [FONTE.slice(0, i), FONTE.slice(i), FONTE.slice(0, i) + FONTE.slice(i + 5)])
                assert.strictEqual(imprimir_original(analisar(texto).programa), texto);
    });

    test("o Se é dono do corpo, e o Senao fica com o Se mais próximo", () => {
        const [se, ...resto] = analisar("Se (nA = 1) Se (nB = 1) nC = 1; Senao nC = 2; nD = 3;").programa.comandos;
        assert.deepStrictEqual(tipos(resto), ["atribuicao"]);
        assert.ok(se.tipo === "se" && !se.senao && se.corpo);
        assert.ok(se.corpo.tipo === "se" && se.corpo.senao);
    });

    test("chamada de método à direita da atribuição", () => {
        const [comando] = analisar("nTem = lItens.Primeiro();").programa.comandos;
        assert.ok(comando.tipo === "atribuicao" && comando.valor && comando.valor.tipo === "chamada");
    });

    test("aceita o que o ERP aceita sem ponto e vírgula", () => {
        const aceitos = [
            'Cur_X.SQL "SELECT A FROM B"\nCur_X.AbrirCursor();',
            "Cur_X.FecharCursor()\nnX = 1;",
            "Se (nX = 1) { nY = 1; };",
            "ExecSql aSQL;",
            'aX = "a" + @ comentário @ "b";',
            "Funcao X(Numero End nRet); Inicio Fim",
        ];
        for (const texto of aceitos) assert.deepStrictEqual(mensagens(texto), [], texto);
    });

    test("função implementada dentro de um bloco não é bloco sem fechar", () => {
        assert.deepStrictEqual(mensagens("Se (nX = 1) { Funcao A(); { nY = 1; } Funcao B(); { nY = 2; } }"), []);
    });

    test("soma muito longa não estoura a pilha", () => {
        const texto = "nX = 1" + " + 1".repeat(20000) + ";";
        const { programa, erros } = analisar(texto);
        assert.deepStrictEqual(erros, []);
        assert.strictEqual(imprimir_original(programa), texto);
    });
});

suite("Recuperação de erro", () => {
    test("um erro não esconde os seguintes nem o código depois dele", () => {
        const texto = "nA = ;\nnB = 2\nnC = (3;\nnD = 4;";
        const { programa, erros } = analisar(texto);
        assert.deepStrictEqual(tipos(programa.comandos), Array(4).fill("atribuicao"));
        assert.deepStrictEqual(
            erros.map((e) => [texto.slice(0, e.inicio).split("\n").length, e.mensagem]),
            [
                [1, "Esperando uma expressão"],
                [2, 'Esperando ";"'],
                [3, 'Esperando ")"'],
            ]
        );
    });

    test("bloco sem fechar é acusado onde abre e não engole a função seguinte", () => {
        const texto = "Funcao A(); {\n  Se (nX = 1) {\n    nY = 1;\n}\n\nFuncao B(); { nY = 2; }";
        const { programa, erros } = analisar(texto);
        assert.deepStrictEqual(tipos(programa.comandos), ["funcao", "funcao"]);
        assert.deepStrictEqual(erros, [{ mensagem: '"{" sem fechar', inicio: 12, fim: 13 }]);
    });

    test("fechamento sobrando, trocado e Senao sem Se", () => {
        assert.deepStrictEqual(mensagens("nX = 1; }\nnY = 2;"), ['"}" não era esperado aqui']);
        assert.deepStrictEqual(mensagens("Se (nX = 1) { nY = 1; Fim;"), ['"{" fechado com "Fim"']);
        assert.deepStrictEqual(mensagens("Senao nX = 1;"), ['"Senao" sem um "Se" antes']);
    });

    test("aspas e comentário sem fechar: só um erro, sem o que eles esconderam", () => {
        assert.deepStrictEqual(mensagens('aX = "abc;\nnY = 1;'), ["Falta fechar as aspas"]);
        assert.deepStrictEqual(mensagens('Calcular("abc);\nnY = 1;'), ["Falta fechar as aspas"]);
        assert.deepStrictEqual(mensagens("nX = 1; /* abc"), ['Falta fechar o comentário com "*/"']);
        assert.deepStrictEqual(mensagens("Funcao X(); { Se (nX = 1) { nY = 1; /* abc } }"), [
            'Falta fechar o comentário com "*/"',
        ]);
    });
});

/* O resto do arquivo está certo: o que está sendo digitado não pode virar um erro em cada linha dele */
suite("Código sendo digitado", () => {
    /* "linha: mensagem" de cada erro */
    const erros = (linhas: string[]) => {
        const texto = linhas.join("\n");
        return analisar(texto).erros.map((e) => `${texto.slice(0, e.inicio).split("\n").length}: ${e.mensagem}`);
    };
    const sem_barra = 'Falta "\\" no fim da linha para o texto continuar na seguinte';

    test("linha nova no meio do SQL, ainda sem a barra", () => {
        const sql = (nova: string) => ['Cur_X.SQL "SELECT A, \\', nova, "  FROM T \\", ' WHERE B = 1";', "Cur_X.AbrirCursor();"];
        assert.deepStrictEqual(erros(sql("  B")), [`2: ${sem_barra}`]);
        assert.deepStrictEqual(erros(sql("")), [`2: ${sem_barra}`]);
        assert.deepStrictEqual(erros(sql("  B \\")), []);
        // * Na última linha do SQL, quem mostra que o texto segue é a aspa que fecha
        assert.deepStrictEqual(erros(['aX = "a \\', "b", 'c" + "d";', "nX = 1;"]), [`2: ${sem_barra}`]);
    });

    test("SQL colado sem nenhuma barra: um erro por linha a corrigir", () => {
        assert.deepStrictEqual(erros(['ExecSql "UPDATE T', "   SET A = 1", ' WHERE B = 2";', "nX = 1;"]), [
            `1: ${sem_barra}`,
            `2: ${sem_barra}`,
        ]);
    });

    test("texto sem a aspa final não engole as linhas de baixo, mesmo que tenham aspas ou SQL", () => {
        const aspas = "1: Falta fechar as aspas";
        assert.deepStrictEqual(erros(['aX = "abc', 'aY = "def";', "nX = 1;"]), [aspas]);
        assert.deepStrictEqual(erros(['aX = "abc', "Se (nX = 1)", '  Cur_X.SQL "SELECT A \\', '   FROM T";']), [aspas]);
        assert.deepStrictEqual(erros(['aX = "abc', '@ diz "x @', "nX = 1;"]), [aspas]);
    });

    test("SQL sem a aspa de abertura", () => {
        const linhas = ["aX = SELECT A, B \\", "  FROM T, U \\", " WHERE A = 1 \\", '   AND B = 2";', "nX = 1;"];
        assert.deepStrictEqual(erros(linhas), ['1: Esperando ";"', "4: Falta fechar as aspas"]);
    });

    test("comando pela metade: o erro fica nele, e a atribuição de baixo continua inteira", () => {
        const metades = ["nX =", "nX = nY +", "Cur_X.", "Definir", "Definir Alfa", "Se (nX =", "Calcular(nX,", "VaPara", "Funcao"];
        for (const metade of metades) {
            const texto = `${metade}\nnZ = Somar(1, 2);\nnW = 3;`;
            const { programa, erros: achados } = analisar(texto);
            assert.deepStrictEqual(achados.map((e) => e.inicio), [metade.length], metade);
            assert.ok(texto.slice(programa.comandos[programa.comandos.length - 1].inicio) === "nW = 3;", metade);
            assert.strictEqual(imprimir_original(programa), texto);
        }
    });

    test("comando que continua na outra linha não é comando pela metade", () => {
        const certos = [
            ["Se (nA = 1 E", "    nB = Somar(1, 2) E", "    Cur_X.nC = 3)", "  nX = 1;"],
            ["Para (", "  nX = 0;", "  nX = 3;", "  nX = nX + 1)", "  nY = 1;"],
            ["nX =", "  Somar(nA,", "    nB);"],
        ];
        for (const linhas of certos) assert.deepStrictEqual(erros(linhas), [], linhas.join(" "));
    });

    test("lista ou tabela sem fechar dá um erro só, e não um por vírgula ou por linha", () => {
        assert.deepStrictEqual(erros(["Funcao Testar(", "Gravar(nA, nB, nC, nD);", "nX = 1;"]).length, 1);
        assert.deepStrictEqual(erros(["Definir Tabela tX[2] = {", "Gravar(nA);", "Cur_X.Proximo();", "nX++;", "nY = 1;"]), [
            '1: "{" sem fechar',
        ]);
    });
});

suite("Símbolos", () => {
    const simbolos = (texto: string) => listar_simbolos(texto, analisar(texto));
    const resumo = (lista: Simbolo[]): string[] =>
        lista.flatMap((s) => [`${s.tipo} ${s.nome} ${s.detalhe}`.trim(), ...resumo(s.filhos).map((f) => "  " + f)]);

    test("tipo, detalhe e o que foi declarado dentro da função", () => {
        assert.deepStrictEqual(resumo(simbolos(FONTE)), [
            "variavel aNome Alfa[10]",
            "variavel nX Numero",
            "cursor Cur_Cli CLIENTE, CIDADE",
            "lista tPos Tabela[4]",
            "servico wsCli interno.com.empresa.Gravar",
            "rotulo FimRegra",
            "funcao Calcular (Numero pVal)",
            "  variavel dHoje Data",
        ]);
    });

    test("prefixo C_ é constante, menos em cursor", () => {
        assert.deepStrictEqual(resumo(simbolos("Definir ALFA C_aUrl; Definir Cursor C_Cli;")), [
            "constante C_aUrl Alfa",
            "cursor C_Cli Cursor",
        ]);
    });

    test("o SQL dentro da função vale para o cursor dela ou, sem ele, para o do arquivo", () => {
        const texto = [
            "Definir Cursor Cur_A; Definir Cursor Cur_B;",
            "Funcao X(); {",
            "  Definir Cursor Cur_B;",
            '  Cur_A.SQL "SELECT N FROM T1"; cur_a.sql "SELECT N FROM T2, t1"; Cur_B.SQL "SELECT N FROM T3";',
            "}",
        ].join("\n");
        assert.deepStrictEqual(resumo(simbolos(texto)), [
            "cursor Cur_A T1, T2",
            "cursor Cur_B Cursor",
            "funcao X ()",
            "  cursor Cur_B T3",
        ]);
    });

    test("comentário e texto não viram símbolo, e os offsets apontam para o nome", () => {
        const texto = '@ Definir Alfa aA; @ aX = "Definir Alfa aB;"; /* Funcao C(); {} */ Definir Alfa aD;';
        const lista = simbolos(texto);
        assert.deepStrictEqual(lista.map((s) => s.nome), ["aD"]);
        assert.strictEqual(texto.slice(lista[0].inicio_nome, lista[0].fim_nome), "aD");
        assert.strictEqual(texto.slice(lista[0].inicio, lista[0].fim), "Definir Alfa aD;");
    });
});

suite("Tabelas do FROM", () => {
    const casos: [string, string[]][] = [
        ["SELECT A.X FROM T1 A, T2 B WHERE A.X = B.X", ["T1", "T2"]],
        ["SELECT X FROM T1 INNER JOIN T2 ON (T1.X = T2.X) LEFT JOIN T3 ON T1.Y = T3.Y ORDER BY X", ["T1", "T2", "T3"]],
        ["SELECT X, (SELECT MAX(Y) FROM T9) FROM T1 WHERE EXISTS (SELECT 1 FROM T8)", ["T1"]],
        ["SELECT X FROM T1 UNION SELECT Y FROM T2, t1", ["T1", "T2"]],
        ["SELECT X FROM (SELECT Y FROM T1, T2) Z", ["T1", "T2"]],
        ["SELECT 'FROM T9' FROM T1 WHERE X = :nX __Inserir(:aFil)", ["T1"]],
        ["UPDATE T1 SET X = 1", []],
    ];
    for (const [sql, tabelas] of casos)
        test(sql, () => assert.deepStrictEqual(tabelas_do_from(sql), tabelas));
});

suite("Nós", () => {
    test("todo nó fica dentro do pai e na ordem do texto", () => {
        percorrer(analisar(FONTE).programa, (e) => {
            if (!e_no(e)) return;
            let pos = e.inicio;
            for (const filho of e.filhos) {
                assert.ok(filho.inicio >= pos && filho.fim <= e.fim, `${e.tipo} em ${e.inicio}`);
                pos = filho.fim;
            }
        });
    });
});
