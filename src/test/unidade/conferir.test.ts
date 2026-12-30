import * as assert from "assert";
import { formatar } from "../../parsers/formatar";
import { conferir_tokens } from "../../sintaxe/conferir";

/* A trava do formatador novo: a saída adulterada de propósito tem de ser recusada */

const aceita = (original: string, formatado: string) => conferir_tokens(original, formatado);
const recusa = (original: string, formatado: string) =>
    assert.throws(() => conferir_tokens(original, formatado), /não bate com o original.*\(\d+:\d+\)$/, formatado);

suite("Conferência do texto formatado", () => {
    const ORIGINAL = [
        "@ início @",
        'Se ((nX=10) E (aY="a b")) Inicio',
        "  Calcular(nX, 2.5); @ depois @",
        "Fim",
        "Cur_X.SQL \"select A, B from T where (C = 'x  y') and D = :nX\";",
        "Cur_X.AbrirCursor()",
        "nZ = nX + 1;",
    ].join("\n");
    const { texto: SAIDA } = formatar("novo", ORIGINAL, "\n", 4);

    /* Troca um trecho da saída, que tem de existir */
    const adulterar = (de: string, para: string) => {
        assert.ok(SAIDA.includes(de), `"${de}" não está em:\n${SAIDA}`);
        return SAIDA.replace(de, () => para);
    };

    test("aceita o que o formatador faz e devolve os caracteres casados", () => {
        const casados = aceita(ORIGINAL, SAIDA);
        let anterior = [-1, -1];
        for (const [ori, fmt] of casados) {
            assert.strictEqual(ORIGINAL[ori].toUpperCase(), SAIDA[fmt].toUpperCase());
            assert.ok(ori > anterior[0] && fmt > anterior[1]);
            anterior = [ori, fmt];
        }
        // * De fora ficam só os dois ";" acrescentados e as "\" do SQL
        const visiveis = SAIDA.replace(/\s/g, "").length;
        assert.strictEqual(visiveis - casados.length, 2 + SAIDA.split("\\").length - 1);
    });

    const ADULTERACOES: { [nome: string]: [string, string][] } = {
        "token trocado": [["nZ", "nW"], [" E ", " OU "], ["nX + 1", "nX - 1"], ["nX = 10", "nX <> 10"]],
        "token sumido": [["nZ = ", "nZ "], [", 2.5", ""], ["Se(", "("], ["+ 1;", "+ 1"], ["Fim;", ""]],
        "token duplicado": [["nZ", "nZ nZ"], ["2.5);", "2.5);;"], ["Fim;", "Fim;;"], ["+ 1", "+ + 1"]],
        "token fora de ordem": [["nX, 2.5", "2.5, nX"], ["nZ = nX", "nX = nZ"]],
        "parêntese a menos ou a mais": [["Se((", "Se("], ['b"))', 'b")'], ["(nX = 10)", "nX = 10"], ["nX + 1", "(nX + 1)"]],
        "tokens colados ou separados": [["2.5", "2 .5"], ["nZ =", "n Z ="], ["Se((nX = 10) E (", "Se((nX = 10)E("]],
        "número alterado": [["10", "11"], ["10", "1"], ["2.5", "25"], ["+ 1", "+ 1.0"]],
        "texto alterado": [["a b", "a c"], ["a b", "a  b"], ["a b", "ab"], ['"a b"', "'a b'"], ['a b"', 'a b "']],
        "SQL alterado": [
            ["A,", "Z,"],
            ["x  y", "x y"],
            ["(C = 'x  y')", "C = 'x  y'"],
            [":nX", ": nX"],
            ["T ", "T U "],
            ["D = :nX", "D = :nY"],
            ["AND", "OR"],
        ],
        "comentário alterado": [
            ["@ depois @", ""],
            ["@ depois @", "@ depois@"],
            ["@ depois @", "/* depois */"],
            ["@ depois @", "@ depois "],
            ["@ início @\n", ""],
            ["2.5); @ depois @", "2.5 @ depois @);"],
        ],
        '";" fora de lugar': [["Inicio", "Inicio;"], ["nX + 1", "nX; + 1"], ["Calcular(nX", "Calcular(;nX"]],
    };
    // * Sem espaço, "10)E(" são os mesmos tokens: esta tem de passar
    const MESMO_CODIGO = "Se((nX = 10)E(";

    for (const [nome, trocas] of Object.entries(ADULTERACOES))
        test(`recusa: ${nome}`, () => {
            for (const [de, para] of trocas) {
                const adulterada = adulterar(de, para);
                if (para === MESMO_CODIGO) aceita(ORIGINAL, adulterada);
                else recusa(ORIGINAL, adulterada);
            }
            recusa(ORIGINAL, SAIDA + " nX");
            recusa(ORIGINAL, SAIDA.slice(0, -3));
        });

    test("recusa comando colado em comentário @ sem fechar", () => {
        aceita("@ aberto\nnX = 1;", "@ aberto\n\tnX = 1;");
        recusa("@ aberto\nnX = 1;", "@ aberto nX = 1;");
        recusa("nX = 1 + @ aberto\n2;", "nX = 1 + @ aberto 2;");
        recusa("nX = 1; @ aberto\nnY = 2;", "nX = 1; @ aberto@\nnY = 2;");
    });

    test('";" a mais só depois de "Fim" e de "AbrirCursor()"', () => {
        aceita("Inicio Fim", "Inicio\nFim;");
        aceita("Cur_X.AbrirCursor() @ c @", "Cur_X.AbrirCursor(); @ c @");
        recusa("Cur_X.FecharCursor()", "Cur_X.FecharCursor();");
        recusa("AbrirCursor()", "AbrirCursor();");
        recusa("nX = Cur_X.Fim", "nX = Cur_X.Fim;");
        recusa("Inicio Fim", "Inicio Fim;;");
        recusa("Inicio Fim;", "Inicio Fim");
    });

    test("texto em várias linhas: só muda o espaço em volta da barra e a tabulação da indentação", () => {
        const original = '"um \\\n\tdois  \\ \n três "';
        aceita(original, '"um      \\\n    dois   \\\n três "');
        recusa(original, '"um      \\\n    dois   \\\n  três "');
        recusa(original, '"um      \\\n    dois   \\\n três"');
        recusa(original, '"um      \\\n    dois três "');
        recusa(original, '"um dois três "');
        recusa('"a  b \\\n c"', '"a b \\\n c"');
        recusa('"a \\ @ ok @\n c"', '"a \\\n c"');
    });

    test("SQL: tira só parênteses que repetem os de fora", () => {
        const sql = (texto: string) => `ExecSql "${texto}";`;
        aceita(sql("delete T where ((A = 1))"), sql("DELETE T WHERE (A = 1)"));
        aceita(sql("delete T where (((A = 1)))"), sql("DELETE T WHERE (A = 1)"));
        recusa(sql("delete T where (A = 1)"), sql("DELETE T WHERE A = 1"));
        recusa(sql("delete T where ((A = 1) or (B = 2))"), sql("DELETE T WHERE (A = 1) OR (B = 2)"));
        recusa(sql("delete T where A in ((1, 2))"), sql("DELETE T WHERE A IN (1, 2)"));
        recusa(sql("delete T where ((A = 1))"), sql("DELETE T WHERE (A = 1))"));
        // * Fora do SQL, nem esses
        recusa("Se ((nX = 1)) nY = 2;", "Se (nX = 1) nY = 2;");
    });

    test("SQL: não separa nem junta o que muda o sentido", () => {
        const sql = (texto: string) => `Cur_X.SQL "${texto}";`;
        for (const [de, para] of [
            ["select 'a''b' from T", "select 'a' 'b' from T"],
            ["select 1E5 from T", "select 1 E5 from T"],
            ["select A from T", "select A fromT"],
            ["select A -- x \\\n from T", "select A -- x from T"],
            ["select A /* x */ from T", "select A from T"],
            ["select 'x \\\n y' from T", "select 'x \\\n     y' from T"],
        ])
            recusa(sql(de), sql(para));
        // * O mesmo texto, fora do SQL, não aceita nem a troca de espaço
        recusa('aX = "select A";', 'aX = "select  A";');
        recusa('aX = "select A";', 'aX = "SELECT A";');
    });
});
