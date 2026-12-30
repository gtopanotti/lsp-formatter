import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { achar_informacao } from "../../sintaxe/informacao";
import { Sugestao, listar_sugestoes } from "../../sintaxe/sugestoes";

/* O que aparece com o cursor no último "|" */
function membros(fonte: string): Sugestao[] | undefined {
    const offset = fonte.lastIndexOf("|");
    assert.ok(offset >= 0);
    const itens = listar_sugestoes(fonte.slice(0, offset) + fonte.slice(offset + 1), offset)?.itens;
    const nomes = itens?.map((s) => s.nome.toLowerCase()) ?? [];
    assert.strictEqual(new Set(nomes).size, nomes.length, "nome repetido: " + fonte);
    return itens;
}
/* Só as colunas e os campos: "CodEmp" ou, com o detalhe, "CodEmp <Numero>" */
const campos = (fonte: string) => membros(fonte)?.flatMap((s) => (s.tipo === "campo" ? [s.nome] : []));
const detalhados = (fonte: string) =>
    membros(fonte)?.flatMap((s) => (s.tipo === "campo" ? [`${s.nome} <${s.detalhe}>`] : []));
const metodos = (fonte: string) => membros(fonte)?.flatMap((s) => (s.tipo === "campo" ? [] : [s.nome]));

const CURSOR = 'Definir Cursor Cur_X;\nCur_X.SQL "SELECT CodEmp, T.NomEmp FROM E070EMP";\n';
const do_select = (lista: string) => detalhados(`Definir Cursor C;\nC.SQL "SELECT ${lista} FROM TAB";\nnX = C.|`);

suite("Autocomplete depois do ponto", () => {
    test("cursor: os métodos e as colunas do SELECT, primeiro o que cabe no lugar", () => {
        const nomes = (fonte: string) => membros(CURSOR + fonte)?.map((s) => s.nome);
        const de_comando = ["AbrirCursor", "Proximo", "FecharCursor"];
        const de_valor = ["SQL", "Achou", "NaoAchou"];
        const colunas = ["CodEmp", "NomEmp"];
        assert.deepStrictEqual(nomes("Cur_X.|"), [...de_comando, ...de_valor, ...colunas]);
        assert.deepStrictEqual(nomes("Se (nX = 1) cur_x.Abr|"), [...de_comando, ...de_valor, ...colunas]);
        for (const expressao of ["nX = Cur_X.|", "Se (Cur_X.|", "Se ((nX = 1) E Cur_X.|", "IntParaAlfa(Cur_X.Cod|, aX);"])
            assert.deepStrictEqual(nomes(expressao), [...colunas, ...de_valor, ...de_comando], expressao);
        assert.deepStrictEqual(detalhados(CURSOR + "Cur_X.|"), ["CodEmp <E070EMP>", "NomEmp <T.NomEmp>"]);
    });

    test("com o código cortado no ponto ou com outro comando embaixo", () => {
        for (const resto of ["", "\n", "\n}", "\nnX = 1;", "\nCur_X.FecharCursor();", ");\nnX = 1;"])
            assert.deepStrictEqual(campos(CURSOR + "Enquanto (Cur_X.|" + resto), ["CodEmp", "NomEmp"], resto);
        assert.ok(membros(CURSOR + "Cur_X.\n|")?.some((s) => s.nome === "Cur_X"));
    });

    test("as formas de coluna: apelido, tabela na frente, expressão e subselect", () => {
        assert.deepStrictEqual(do_select("CodEmp AS Emp, T.CodFil Fil, CodCli"), ["Emp <CodEmp>", "Fil <T.CodFil>", "CodCli <TAB>"]);
        assert.deepStrictEqual(do_select("dbo.TAB.CodEmp, E008CEP.CepIni CepIni"), ["CodEmp <dbo.TAB.CodEmp>", "CepIni <E008CEP.CepIni>"]);
        assert.deepStrictEqual(do_select("MAX(CodEmp), VlrA + VlrB, A || B, COUNT(*), 'x', NULL, :nEmp, CodFil"), ["CodFil <TAB>"]);
        assert.deepStrictEqual(do_select("SUM(VlrA + VlrB) Total, 0 AS Zero, :nEmp AS Emp"), ["Total <SUM(VlrA + VlrB)>", "Zero <0>", "Emp <:nEmp>"]);
        assert.deepStrictEqual(do_select("CASE WHEN A = 1 THEN B ELSE C END, CASE WHEN A = 1 THEN B END Tipo"), [
            "Tipo <CASE WHEN A = 1 THEN B END>",
        ]);
        assert.deepStrictEqual(do_select("(SELECT MAX(A) FROM T2), (SELECT A, B FROM T3) AS Sub, C"), [
            "Sub <(SELECT A, B FROM T3)>",
            "C <TAB>",
        ]);
        for (const antes of ["DISTINCT ", "ALL ", "TOP 10 ", "TOP (10) ", "DISTINCT TOP 5 PERCENT "])
            assert.deepStrictEqual(do_select(antes + "T.CodEmp, CodFil"), ["CodEmp <T.CodEmp>", "CodFil <TAB>"], antes);
        assert.deepStrictEqual(do_select("A, a, T.A"), ["A <TAB>"]);
    });

    test("UNION e WITH: valem as colunas do primeiro SELECT de fora", () => {
        const de = (sql: string) => campos(`Definir Cursor C;\nC.SQL "${sql}";\nnX = C.|`);
        assert.deepStrictEqual(de("SELECT A, B FROM T1 UNION SELECT C, D FROM T2"), ["A", "B"]);
        assert.deepStrictEqual(de("(SELECT A FROM T1) UNION ALL (SELECT C FROM T2)"), ["A"]);
        assert.deepStrictEqual(de("WITH X AS (SELECT Z FROM T1) SELECT A FROM X"), ["A"]);
    });

    test("comentário e quebra de linha no SQL não viram coluna", () => {
        const sql = "SELECT CodEmp, \\\n  /* CodFil, */ NomEmp, \\ @ CodCli, @\n -- SigEmp, \\\n CodSnf \\\n FROM T";
        assert.deepStrictEqual(campos(`Definir Cursor C;\nC.SQL "${sql}";\nnX = C.|`), ["CodEmp", "NomEmp", "CodSnf"]);
        assert.deepStrictEqual(campos(`Definir Cursor C;\n@ C.SQL "SELECT A FROM T"; @\nnX = C.|`), []);
    });

    test("quando pode haver outras colunas, entram também as já usadas com o cursor", () => {
        const com = (sql: string) => campos(`Definir Cursor C;\nC.SQL ${sql};\nnX = C.Usada;\nnX = C.|`);
        assert.deepStrictEqual(com('"SELECT * FROM T"'), ["Usada"]);
        assert.deepStrictEqual(com('"SELECT T.*, A FROM T"'), ["A", "Usada"]);
        assert.deepStrictEqual(com('"SELECT A, " + aMais + " FROM T"'), ["A", "Usada"]);
        assert.deepStrictEqual(com('"SELECT A, Cod" + aFim + ", " + aIni + "Emp, " + aCol + " AS B FROM T"'), ["A", "B", "Usada"]);
        assert.deepStrictEqual(com("aSql"), ["Usada"]);
        assert.deepStrictEqual(com('"SELECT A, B"'), ["A", "Usada"]);
        assert.deepStrictEqual(com('"SELECT A, " + "B FROM T WHERE " + aFiltro'), ["A", "B"]);
        assert.deepStrictEqual(campos("Funcao F(Cursor pC);\n{\n    nX = pC.CodEmp;\n    nY = pC.|\n}"), ["CodEmp"]);
        assert.deepStrictEqual(campos("Definir Cursor C;\nnX = C.Cod|"), []);
    });

    test("mais de um SQL no cursor: o que vale na posição ou, na dúvida, todos os possíveis", () => {
        const sql = (coluna: string) => `C.SQL "SELECT ${coluna} FROM T";`;
        const de = (fonte: string) => campos("Definir Cursor C;\n" + fonte);
        assert.deepStrictEqual(de(`${sql("A")} nX = C.|; ${sql("B")}`), ["A"]);
        assert.deepStrictEqual(de(`${sql("A")} ${sql("B")} nX = C.|;`), ["B"]);
        assert.deepStrictEqual(de(`Se (nX = 1) { ${sql("A")} } Senao { ${sql("B")} nX = C.|; }`), ["B"]);
        assert.deepStrictEqual(de(`${sql("Z")} Se (nX = 1) { ${sql("A")} } Senao { nX = C.|; }`), ["Z"]);
        assert.deepStrictEqual(de(`Se (nX = 1) ${sql("A")} Senao ${sql("B")} nX = C.|;`), ["B", "A"]);
        assert.deepStrictEqual(de(`${sql("A")} Enquanto (nX = 1) { ${sql("B")} } nX = C.|;`), ["B", "A"]);
        assert.deepStrictEqual(de(`nX = C.|; ${sql("A")} ${sql("B")}`), ["A", "B"]);
    });

    test("SQL em outra função: a da própria função vale mais", () => {
        const FONTE = [
            "Definir Cursor C;",
            'Funcao Um(); { C.SQL "SELECT A FROM T"; {1} }',
            "Funcao Dois(); { {2} }",
            'Funcao Tres(); { C.SQL "SELECT B FROM T"; {3} }',
        ].join("\n");
        const em = (lugar: number) => campos(FONTE.replace(`{${lugar}}`, "nX = C.|;").replace(/\{\d\}/g, ""));
        assert.deepStrictEqual(em(1), ["A"]);
        assert.deepStrictEqual(em(2), ["A", "B"]);
        assert.deepStrictEqual(em(3), ["B"]);
    });

    test("escopo: cursores de mesmo nome em funções diferentes não se misturam", () => {
        const FONTE = [
            'Funcao Um(); { Definir Cursor C; C.SQL "SELECT A FROM T"; nX = C.A1; {1} }',
            'Funcao Dois(); { Definir Cursor C; C.SQL "SELECT B, * FROM T"; nX = C.B1; {2} }',
        ].join("\n");
        const em = (lugar: number) => campos(FONTE.replace(`{${lugar}}`, "nX = c.|").replace(/\{\d\}/g, ""));
        assert.deepStrictEqual(em(1), ["A"]);
        assert.deepStrictEqual(em(2), ["B", "B1"]);
    });

    test("lista: os métodos e os campos criados no arquivo", () => {
        const LISTA = 'Definir Lista lX;\nlX.AdicionarCampo("CodCli", Numero);\nlX.AdicionarCampo("NomCli", alfa, 100);\n';
        assert.deepStrictEqual(detalhados(LISTA + "lX.|"), ["CodCli <Numero>", "NomCli <Alfa>"]);
        assert.deepStrictEqual(metodos(LISTA + "lX.|"), [
            "DefinirCampos",
            "AdicionarCampo",
            "EfetivarCampos",
            "Adicionar",
            "Editar",
            "Gravar",
            "Excluir",
            "Limpar",
            "Primeiro",
            "Proximo",
            "Chave",
            "SetarChave",
            "VaiParaChave",
            "FDA",
        ]);
        // * Campo criado com o nome numa variável, ou em outro arquivo
        assert.deepStrictEqual(campos(LISTA + "lX.AdicionarCampo(aCampo, Alfa);\nlX.Outro = 1;\nlX.|"), ["CodCli", "NomCli", "Outro"]);
        assert.deepStrictEqual(campos("Definir Lista lX;\nlX.Outro = 1;\nlX.|"), ["Outro"]);
    });

    test("tabela: os campos do Definir", () => {
        const TABELA = "Definir Tabela tX[10] = { Numero nPos; Alfa aNom[30]; };\n";
        for (const uso of ["tX[1].|", "tX[tX[1].nPos].|", "tX.|", "nX = tX[nI].n|"])
            assert.deepStrictEqual(detalhados(TABELA + uso), ["nPos <Numero>", "aNom <Alfa[30]>"], uso);
        assert.deepStrictEqual(metodos(TABELA + "tX[1].|"), []);
    });

    test("serviço e objeto desconhecido: só o que já foi usado com ele, no mesmo nível", () => {
        const SERVICO = [
            "Definir interno.com.empresa.Gravar wsX;",
            "wsX.Modo = 1;",
            "wsX.Dados.CriarLinha();",
            "wsX.Dados[1].CodCli = 1;",
            "wsX.Dados.Itens.Seq = 1;",
            "wsX.Executar();",
            "E070EMP.CodEmp = 1;",
            "",
        ].join("\n");
        const nomes = (uso: string) => membros(SERVICO + uso)?.map((s) => s.nome + (s.tipo === "metodo" ? s.detalhe : ""));
        assert.deepStrictEqual(nomes("wsX.|"), ["Executar()", "Modo", "Dados"]);
        assert.deepStrictEqual(nomes("wsX.Dados.|"), ["CriarLinha()", "CodCli", "Itens"]);
        assert.deepStrictEqual(nomes("wsX.dados[2].itens.|"), ["Seq"]);
        assert.deepStrictEqual(nomes("nX = E070EMP.|"), ["CodEmp"]);
        assert.strictEqual(nomes("wsX.Outros.|"), undefined);
        assert.strictEqual(nomes("wsY.|"), undefined);
        assert.strictEqual(nomes("wsX.Mod|").includes("Mod"), false);
    });

    test("nada em comentário, em texto, em número e no tipo do Definir", () => {
        for (const uso of ["@ Cur_X.| @", "@ Cur_X.|", "/* Cur_X.| */", 'aX = "Cur_X.|";', 'aX = "Cur_X.|', "nX = 1.|", "nX = 1.5|", "nX = 1.|5;"])
            assert.strictEqual(membros(CURSOR + uso), undefined, uso);
        assert.strictEqual(membros("interno.com = 1;\nDefinir interno.|"), undefined);
        for (const uso of [".|", "].|", "[.|", "(1).|", "C..|", "C[.|", "Fim.|"]) assert.strictEqual(membros(uso), undefined, uso);
    });
});

suite("Informação do membro", () => {
    const informacao = (fonte: string) => {
        const offset = fonte.indexOf("|");
        const texto = fonte.replace("|", "");
        return achar_informacao(texto, analisar(texto), offset)?.declaracoes;
    };

    test("coluna de cursor, campo de lista e de tabela: de onde vêm", () => {
        assert.deepStrictEqual(informacao(CURSOR + "nX = Cur_X.nom|emp;"), ["SELECT T.NomEmp FROM E070EMP"]);
        assert.deepStrictEqual(informacao('Definir Lista lX;\nlX.AdicionarCampo("CodCli", Numero);\nlX.Cod|Cli = 1;'), ["Numero CodCli"]);
        assert.deepStrictEqual(informacao("Definir Tabela tX[2] = { Alfa aNom[30]; };\ntX[1].|aNom = 1;"), ["Alfa[30] aNom"]);
    });

    test("nada em método, em coluna que não está no SELECT e em serviço", () => {
        for (const uso of ["Cur_X.Abrir|Cursor();", "Se (Cur_X.Ach|ou)", "nX = Cur_X.Cod|Fil;", "nX = Cur_X.CodEmp|@ x @;", "wsX.Mo|do = 1;", "@ Cur_X.Cod|Emp @"])
            assert.strictEqual(informacao(CURSOR + uso), undefined, uso);
    });
});
