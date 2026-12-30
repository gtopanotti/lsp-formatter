import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { achar_definicao, achar_implementacoes } from "../../sintaxe/definicao";
import { achar_ocorrencias, listar_ocorrencias } from "../../sintaxe/ocorrencias";

/* Offset do meio da n-ésima ocorrência do nome no texto, contando como o editor: diferencia
 * maiúsculas e não olha se é código */
function offset_de(texto: string, nome: string, ocorrencia: number) {
    let offset = -1;
    for (let i = 0; i < ocorrencia; i++) offset = texto.indexOf(nome, offset + 1);
    assert.ok(offset >= 0, `não achei ${nome} (${ocorrencia})`);
    return offset + 1;
}

const linha = (texto: string, offset: number) => texto.slice(0, offset).split("\n").length;

/* Linhas (a partir de 1) das referências e da definição */
function referencias(texto: string, nome: string, ocorrencia = 1) {
    const achadas = achar_ocorrencias(analisar(texto), offset_de(texto, nome, ocorrencia));
    return (achadas?.todas ?? []).map((o) => {
        assert.strictEqual(texto.slice(o.inicio, o.fim).toLowerCase(), nome.toLowerCase());
        return linha(texto, o.inicio);
    });
}
function definicao(texto: string, nome: string, ocorrencia = 1) {
    const achada = achar_definicao(analisar(texto), offset_de(texto, nome, ocorrencia));
    return (achada?.destinos ?? []).map((d) => linha(texto, d.nome.inicio));
}

suite("Ocorrências: variável e cursor", () => {
    const FONTE = [
        /* 1 */ "Definir Numero nCod;",
        /* 2 */ "Definir Cursor Cur_Cli;",
        /* 3 */ "NCOD = nCod + 1; @ nCod @",
        /* 4 */ 'Cur_Cli.SQL "SELECT nCod FROM T \\',
        /* 5 */ '             WHERE T.COD = :nCod AND H = \'HH24:nCod\'";',
        /* 6 */ "cur_cli.AbrirCursor();",
        /* 7 */ "Se (Cur_Cli.nCod > 0) Mensagem(Retorna, \"nCod\");",
        /* 8 */ 'aSql = "DELETE T WHERE COD=:NCOD";',
        /* 9 */ "tPos[nCod].nCod = 1;",
    ].join("\n");

    test("sem diferenciar maiúsculas, com o SQL e sem comentário, texto e coluna", () => {
        assert.deepStrictEqual(referencias(FONTE, "nCod"), [1, 3, 3, 5, 8, 9]);
        assert.deepStrictEqual(referencias(FONTE, "Cur_Cli"), [2, 4, 6, 7]);
    });

    test("a definição é o Definir, também a partir do SQL e dele mesmo", () => {
        assert.deepStrictEqual(definicao(FONTE, "NCOD"), [1]);
        assert.deepStrictEqual(definicao(FONTE, "nCod"), [1]);
        assert.deepStrictEqual(definicao(FONTE, ":nCod AND"), [1]);
        assert.deepStrictEqual(definicao(FONTE, "cur_cli"), [2]);
    });

    test("coluna do cursor, texto, comentário e variável sem Definir não levam a lugar nenhum", () => {
        for (const trecho of ["nCod @", "nCod FROM", "nCod'", "nCod > 0", 'nCod")', "nCod = 1", "aSql"])
            assert.deepStrictEqual(definicao(FONTE, trecho), [], trecho);
    });

    test(":BLOB(aDados) é a variável aDados, e ::tipo não é variável", () => {
        const texto = 'Definir Alfa aDados;\nExecSqlEx("UPDATE T SET X = :BLOB(aDados), Y = 1::aDados", nErro, aMsg);';
        assert.deepStrictEqual(referencias(texto, "aDados"), [1, 2]);
    });

    test("campo de tabela não é variável; o tamanho dela é", () => {
        const texto = "Definir Numero nPos;\nDefinir Tabela tPos[nPos] = { Numero nPos; };\nnPos = 1;";
        assert.deepStrictEqual(referencias(texto, "nPos"), [1, 2, 3]);
    });

    test("sem Definir, ainda lista os usos", () => {
        assert.deepStrictEqual(referencias("xCont = 1;\nxCont++;", "xCont"), [1, 2]);
    });
});

suite("Ocorrências: escopo", () => {
    test("a declarada na função não se mistura com a do arquivo", () => {
        const texto = [
            /* 1 */ "Definir Numero nX;",
            /* 2 */ "nX = 1;",
            /* 3 */ "Funcao A(); {",
            /* 4 */ "  Definir Numero nX;",
            /* 5 */ '  ExecSql "DELETE T WHERE X = :nX";',
            /* 6 */ "}",
            /* 7 */ "Funcao B(); { nX = 2; }",
        ].join("\n");
        assert.deepStrictEqual(referencias(texto, "nX", 1), [1, 2, 7]);
        assert.deepStrictEqual(referencias(texto, "nX", 3), [4, 5]);
        assert.deepStrictEqual(definicao(texto, "nX", 4), [4]);
        assert.deepStrictEqual(definicao(texto, "nX", 5), [1]);
    });

    test("sem declaração na função nem no arquivo, vale a da função mais próxima acima", () => {
        const texto = [
            /* 1 */ "Funcao A(); { Definir Cursor cItem; }",
            /* 2 */ "Funcao B(); { Definir Cursor cItem; }",
            /* 3 */ "Funcao C(); { cItem.AbrirCursor(); }",
            /* 4 */ "Funcao D(); { Definir Cursor cItem; }",
        ].join("\n");
        assert.deepStrictEqual(definicao(texto, "cItem", 3), [2]);
        assert.deepStrictEqual(referencias(texto, "cItem", 2), [2, 3]);
        assert.deepStrictEqual(referencias(texto, "cItem", 1), [1]);
    });

    test("parâmetro só vale na função dele", () => {
        const texto = [
            /* 1 */ "Definir Funcao A(Numero pVal);",
            /* 2 */ "Funcao A(Numero pVal); { nX = pVal; }",
            /* 3 */ "Funcao B(); { nX = pVal; }",
        ].join("\n");
        assert.deepStrictEqual(referencias(texto, "pVal", 1), [1]);
        assert.deepStrictEqual(referencias(texto, "pVal", 2), [2, 2]);
        assert.deepStrictEqual(definicao(texto, "pVal", 3), [2]);
        assert.deepStrictEqual(definicao(texto, "pVal", 4), []);
    });

    test("declarada duas vezes no mesmo lugar, leva às duas", () => {
        assert.deepStrictEqual(definicao("Definir Data dA;\nDefinir Data dA;\ndA = 0;", "dA", 3), [1, 2]);
    });
});

suite("Ocorrências: função e rótulo", () => {
    const FONTE = [
        /* 1 */ "Definir Funcao Gravar();",
        /* 2 */ "Se (nX = 1) VaPara Fim_Regra;",
        /* 3 */ "GRAVAR();",
        /* 4 */ "Gravar = 1; Cur.Gravar();",
        /* 5 */ "fim_regra:",
        /* 6 */ "Funcao Gravar(); { Mensagem(Erro, aMsg); }",
        /* 7 */ "Mensagem(Erro, aMsg);",
    ].join("\n");

    test("função: declaração, implementação e chamadas, sem a variável e o método de mesmo nome", () => {
        assert.deepStrictEqual(referencias(FONTE, "Gravar", 1), [1, 3, 6]);
        assert.deepStrictEqual(referencias(FONTE, "Gravar", 2), [4]);
        assert.deepStrictEqual(definicao(FONTE, "GRAVAR"), [6]);
    });

    test("nativa: lista as chamadas, sem definição", () => {
        assert.deepStrictEqual(referencias(FONTE, "Mensagem"), [6, 7]);
        assert.deepStrictEqual(definicao(FONTE, "Mensagem"), []);
    });

    test("VaPara leva ao rótulo", () => {
        assert.deepStrictEqual(definicao(FONTE, "Fim_Regra"), [5]);
        assert.deepStrictEqual(referencias(FONTE, "fim_regra"), [2, 5]);
    });
});

suite("Função com o corpo em outro arquivo", () => {
    /* O nome da função que falta procurar em outro arquivo */
    const sem_corpo = (texto: string, nome: string, ocorrencia = 1) =>
        achar_definicao(analisar(texto), offset_de(texto, nome, ocorrencia))?.sem_corpo;

    test("só a função que não é nativa nem tem o corpo no fonte", () => {
        assert.strictEqual(sem_corpo("Registrar();", "Registrar"), "registrar");
        assert.strictEqual(sem_corpo("Definir Funcao Registrar();\nRegistrar();", "Registrar", 1), "registrar");
        assert.strictEqual(sem_corpo("Definir Funcao Registrar();\nRegistrar();", "Registrar", 2), "registrar");
        assert.strictEqual(sem_corpo("Registrar();\nFuncao Registrar(); { }", "Registrar"), undefined);
        assert.strictEqual(sem_corpo("Mensagem(Erro, aMsg);", "Mensagem"), undefined);
        assert.strictEqual(sem_corpo("Definir Funcao Mensagem();\nMensagem();", "Mensagem", 2), "mensagem");
        for (const [texto, nome] of [
            ["Registrar = 1;", "Registrar"],
            ["Cur_X.Registrar();", "Registrar"],
            ["@ Registrar(); @", "Registrar"],
            ["VaPara Registrar;", "Registrar"],
            ["Se (nX = 1) { }", "Se"],
        ])
            assert.strictEqual(sem_corpo(texto, nome), undefined, texto);
    });

    test("o corpo no texto do outro arquivo: todos os que tem, com a função inteira", () => {
        const texto = "Definir Funcao Registrar();\nRegistrar();\nFuncao /* x */ REGISTRAR(Numero nP); { nX = nP; }\nFuncao Registrar(); Inicio Fim;";
        assert.deepStrictEqual(
            achar_implementacoes(texto, "registrar").map(({ trecho, nome }) => [
                texto.slice(trecho.inicio, trecho.fim),
                texto.slice(nome.inicio, nome.fim),
            ]),
            [
                ["Funcao /* x */ REGISTRAR(Numero nP); { nX = nP; }", "REGISTRAR"],
                ["Funcao Registrar(); Inicio Fim;", "Registrar"],
            ]
        );
        assert.deepStrictEqual(achar_implementacoes("Definir Funcao Registrar();\nRegistrar();\nFuncao RegistrarTudo(); { }", "registrar"), []);
        assert.deepStrictEqual(achar_implementacoes("Funcao Registrar(", "registrar").length, 1);
    });
});

suite("Ocorrências: código pela metade", () => {
    test("cortado em qualquer ponto, os offsets continuam apontando para o nome", () => {
        const texto = 'Definir Funcao A(Numero p);\nFuncao A(Numero p); { Cur.SQL "SELECT X WHERE Y = :p"; VaPara R; R: tX[p].c = A(p); }';
        for (let i = 0; i <= texto.length; i++)
            for (const parte of [texto.slice(0, i), texto.slice(i)])
                for (const o of listar_ocorrencias(analisar(parte)))
                    assert.strictEqual(parte.slice(o.inicio, o.fim).toLowerCase(), o.valor);
    });
});
