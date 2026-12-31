import * as assert from "assert";
import { Sugestao, listar_sugestoes } from "../../sintaxe/sugestoes";

function sugerir(fonte: string, de_fora: string[] = []) {
    const offset = fonte.indexOf("|");
    assert.ok(offset >= 0);
    const sugestoes = listar_sugestoes(fonte.replace("|", ""), offset, de_fora);
    if (sugestoes) {
        const nomes = [...sugestoes.itens, ...sugestoes.nativas].map((s) => s.nome.toLowerCase());
        assert.strictEqual(new Set(nomes).size, nomes.length, "nome repetido: " + fonte);
    }
    return sugestoes;
}
const achar = (fonte: string, nome: string, de_fora?: string[]): Sugestao | undefined =>
    sugerir(fonte, de_fora)?.itens.find((s) => s.nome === nome);
const nomes = (fonte: string) => sugerir(fonte)?.itens.map((s) => s.nome);

const FONTE = [
    "Definir Alfa aNome[30];",
    "Definir Cursor Cur_X;",
    "Funcao Um(Numero End pUm); { Definir Numero nUm; pUm = CodEmp; {1} }",
    "Funcao Dois(Numero pDois); { Definir Data aNome; {2} }",
    "{3}",
].join("\n");
const em = (lugar: number, digitado = "x|") =>
    FONTE.replace(`{${lugar}}`, digitado).replace(/\{\d\}/g, "");

suite("Autocomplete", () => {
    test("nativas, funções, variáveis e palavras reservadas, sem repetir", () => {
        assert.ok(sugerir("|")?.nativas.some((n) => n.nome === "IntParaAlfa"));
        assert.deepStrictEqual(achar(em(3), "Um"), { tipo: "funcao", nome: "Um", detalhe: "Um(Numero End pUm)" });
        assert.deepStrictEqual(achar(em(3), "Cur_X"), { tipo: "cursor", nome: "Cur_X", detalhe: "Cursor" });
        assert.strictEqual(achar(em(3), "Definir")?.tipo, "reservada");
        const com_nome_de_nativa = sugerir("Funcao Truncar(Alfa pX); { }\nx|");
        assert.ok(!com_nome_de_nativa?.nativas.some((n) => n.nome === "Truncar"));
        assert.strictEqual(com_nome_de_nativa?.itens.filter((s) => s.nome === "Truncar").length, 1);
    });

    test("escopo: a da função esconde a do arquivo, e parâmetro não sai da função", () => {
        assert.strictEqual(achar(em(3), "aNome")?.detalhe, "Alfa[30]");
        assert.strictEqual(achar(em(2), "aNome")?.detalhe, "Data");
        assert.strictEqual(achar(em(1), "pUm")?.detalhe, "Numero End");
        for (const lugar of [2, 3]) assert.ok(!nomes(em(lugar))?.includes("pUm"), "pUm em " + lugar);
        // * O Definir de uma função vale para as seguintes
        assert.strictEqual(achar(em(2), "nUm")?.detalhe, "Numero");
    });

    test("dentro de função ainda sem o }", () => {
        assert.strictEqual(achar("Funcao Um(Numero pUm);\n{\n    x|", "pUm")?.detalhe, "Numero");
        assert.strictEqual(achar("Funcao Um(Numero pUm);\n{\n    |\n", "pUm")?.detalhe, "Numero");
        assert.ok(!nomes("Funcao Um(Numero pUm);\n{\n}\n|")?.includes("pUm"));
    });

    test("variável usada sem Definir, e não o próprio nome que se está digitando", () => {
        assert.strictEqual(achar(em(3), "CodEmp")?.tipo, "variavel");
        assert.ok(!nomes("nNova|")?.includes("nNova"));
        assert.ok(nomes("nNova = 1;\nnNova|")?.includes("nNova"));
    });

    test("as outras palavras do texto e dos outros documentos continuam, uma vez cada", () => {
        const fonte = '@ observacao @\nCur_X.SQL "SELECT Coluna, COLUNA FROM T";\nx|';
        assert.strictEqual(achar(fonte, "observacao")?.tipo, "palavra");
        assert.strictEqual(achar(fonte, "Coluna")?.tipo, "palavra");
        assert.strictEqual(achar(fonte, "vizinha", ["vizinha", "COLUNA", "intparaalfa"])?.tipo, "palavra");
    });

    test("nada em comentário, em texto e depois do ponto", () => {
        for (const codigo of ["@ x|", "@ x| @", "/* x|", 'aT = "x|";', 'aT = "x|', 'aT = "HH24:|";', "Cur_X.|", "Cur_X.x|"])
            assert.strictEqual(sugerir(codigo), undefined, codigo);
    });

    test("depois do : no SQL, só as variáveis que cabem ali", () => {
        for (const digitado of [":|", ":aN|", ":BLOB(|"]) {
            const itens = nomes(em(3, `Cur_X.SQL "SELECT A FROM T WHERE B = ${digitado}";`));
            assert.deepStrictEqual(itens?.sort(), ["CodEmp", "aNome", "nUm"], digitado);
        }
        assert.strictEqual(sugerir(em(3, "FimRegra:|")), undefined);
    });

    test("nada onde o nome está sendo criado", () => {
        for (const codigo of ["Definir |", "Definir Alfa a|", "Funcao F|", "Definir Funcao F|", "Funcao F(N|", "Funcao F(Numero End n|"])
            assert.strictEqual(sugerir(codigo), undefined, codigo);
        assert.strictEqual(sugerir("Definir interno.com.empresa.Servico ws|"), undefined);
        assert.ok(sugerir("Cur_X.SQL a|"));
        assert.ok(sugerir("Se (nX = 1) M|"));
    });

    test("palavra reservada inteira não tem sugestão, para o Enter quebrar a linha", () => {
        for (const palavra of ["Inicio|", "Fim|", "senao|", "Pare|"]) assert.strictEqual(sugerir(palavra), undefined, palavra);
        assert.strictEqual(sugerir("Inici|")?.incompletas, true);
        assert.strictEqual(sugerir("Inici_|")?.incompletas, false);
    });

    test("snippets: só onde começa um comando e a linha acaba ali", () => {
        const TODOS = ["Cursor", "Cursor", "Funcao", "ExecSqlEx", "Transacao", "Mensagem", "SQL_Criar"];
        const SEM_FUNCAO = TODOS.filter((nome) => nome !== "Funcao");
        const snippets = (fonte: string) => sugerir(fonte)?.snippets.map((s) => s.nome);
        for (const fonte of [
            "|",
            "x|",
            "nX = 1;\nx|\nnX = 2;",
            "Se (nX = 1) { x| }",
            "Se (nX = 1)\nInicio\n  |\nFim;",
            "FimRegra:\n|",
            "x| @ nota @",
            "Funcao Um(); { }\nx|",
            "Mostrar(1, 2;\nx|",
        ])
            assert.deepStrictEqual(snippets(fonte), TODOS, fonte);
        for (const fonte of ["Funcao Um(); { x| }", "Funcao Um();\nInicio\n  Se (nX = 1) {\n    |\n"])
            assert.deepStrictEqual(snippets(fonte), SEM_FUNCAO, fonte);
        for (const fonte of ["Se (nX = 1) x|", "Se ((nX = 1) E (nY = 2))\n  |", "Se (nX = 1) nX = 2; Senao x|", "Enquanto (nX < 5) |", "Se (nX = 1)\n  x|\nSenao\n  nX = 3;"])
            assert.deepStrictEqual(snippets(fonte), ["Mensagem"], fonte);
        for (const fonte of [
            "nX = x|",
            "Se (x|",
            "Para (nX = 1; x|",
            "Para (nX = 1; nX < Total(2); x|)",
            "Mostrar(1) x|",
            "nX = 1 + (2) |",
            "x| = 1;",
            "|nX = 1;",
            "Mensage|m",
            "Mensagem|(Erro, aMsg);",
            // * Entre o corpo do "Se" e o "Senao"
            "Se (nX = 1)\n  nX = 2;\nx|\nSenao\n  nX = 3;",
            "Se (nX = 1) { nX = 2; }\n|\n@ nota @\nSenao nX = 3;",
        ])
            assert.deepStrictEqual(snippets(fonte), [], fonte);
    });

    test("snippets: nada depois do ponto, em comentário, em texto e onde o nome está sendo criado", () => {
        for (const fonte of ["Cur_X.|", "@ x|", "/* x| */", 'aX = "x|";', "Definir |", "Definir Cursor c|", "Funcao F|"])
            assert.ok(!sugerir(fonte)?.snippets.length, fonte);
        for (const fonte of ["Definir Lista lX;\nlX.|", 'Cur_X.SQL "SELECT A FROM T WHERE B = :|";', "VaPara |"])
            assert.deepStrictEqual(sugerir(fonte)?.snippets, [], fonte);
    });

    test("snippets: a palavra reservada inteira não traz nenhum, menos \"cursor\", que não começa um comando", () => {
        for (const palavra of ["Se|", "Definir|", "Funcao|", "para|", "Fim|", "alfa|"])
            assert.strictEqual(sugerir(palavra), undefined, palavra);
        const { itens, nativas, snippets } = sugerir("cursor|")!;
        assert.deepStrictEqual([itens.length, nativas.length, snippets.map((s) => s.nome)], [0, 0, ["Cursor", "Cursor"]]);
        assert.strictEqual(sugerir("nX = cursor|"), undefined);
    });

    test("depois de VaPara, os rótulos", () => {
        assert.deepStrictEqual(nomes("FimRegra:\nVaPara |"), ["FimRegra"]);
    });
});
