import * as assert from "assert";
import { analisar } from "../../sintaxe/analisar";
import { escrever_assinatura } from "../../sintaxe/funcoes";
import { achar_informacao } from "../../sintaxe/informacao";

/* O que aparece com o mouse no "|": a assinatura (com o contrato em cima) ou as declarações */
function informacao(fonte: string) {
    const offset = fonte.indexOf("|");
    assert.ok(offset >= 0);
    const texto = fonte.replace("|", "");
    const achada = achar_informacao(texto, analisar(texto), offset);
    if (achada?.de_fora !== undefined) return "de fora: " + achada.de_fora;
    if (!achada?.funcao) return achada?.declaracoes.join("\n");
    const { contrato } = achada.funcao;
    return (contrato ? contrato + "\n" : "") + escrever_assinatura(achada.funcao).texto;
}

suite("Informação do nome", () => {
    test("nativa: a assinatura, com o End", () => {
        assert.strictEqual(informacao("int|paraalfa(nX, aX);"), "IntParaAlfa(Numero Num_Origem, Alfa End Alfa_Destino)");
        assert.strictEqual(informacao("Inventada|(nX);"), "de fora: inventada");
    });

    test("função do arquivo: vale a implementação, mesmo com nome de nativa", () => {
        const fonte = "Definir Funcao Somar();\nSom|ar(1, nT);\nFuncao Somar(numero pA, Numero  End pT); { pT = pA; }";
        assert.strictEqual(informacao(fonte), "Somar(Numero pA, Numero End pT)");
        assert.strictEqual(informacao("Funcao Truncar(Alfa pX); { }\nTrun|car(aX);"), "Truncar(Alfa pX)");
        assert.strictEqual(informacao("Definir Funcao Somar(Numero pA);\nSom|ar(1);"), "Somar(Numero pA)");
    });

    test("contrato: os comentários logo acima, sem linha em branco e sem o do comando anterior", () => {
        const com = (acima: string) => informacao(`${acima}Funcao Som|ar(); { }`);
        assert.strictEqual(com("@ soma @\n@ retorno: nT @\n"), "@ soma @\n@ retorno: nT @\nSomar()");
        assert.strictEqual(com("nX = 1; @ um @\n@ soma @\n"), "@ soma @\nSomar()");
        assert.strictEqual(com("nX = 1; @ um @\n"), "Somar()");
        assert.strictEqual(com("@ outro assunto @\n\n"), "Somar()");
        assert.strictEqual(com("{\r\n    /* soma\r\n       tudo */\r\n    "), "/* soma\n   tudo */\nSomar()");
        const so_na_declaracao = "@ soma @\nDefinir Funcao Somar();\n\nFuncao Som|ar(); { }";
        assert.strictEqual(informacao(so_na_declaracao), "@ soma @\nSomar()");
    });

    test("variável, cursor e parâmetro: o que o Definir diz, no escopo certo", () => {
        const FONTE = [
            "Definir Alfa aNome[ 30 ];",
            "Definir Cursor Cur_X;",
            "Funcao Somar(Numero End nT);",
            "{ Definir Data aNome; aNome = 1; nT = 2; }",
            'Cur_X.SQL "SELECT aNome FROM T WHERE N = :ANOME";',
        ].join("\n");
        const em = (trecho: string) => informacao(FONTE.replace(trecho.replace("|", ""), trecho));
        assert.strictEqual(em(":AN|OME"), "Definir Alfa aNome[30]");
        assert.strictEqual(em("aNome| = 1"), "Definir Data aNome");
        assert.strictEqual(em("n|T = 2"), "Numero End nT");
        assert.strictEqual(em("Cur|_X.SQL"), "Definir Cursor Cur_X");
        assert.strictEqual(em("SELECT aN|ome"), undefined);
    });

    test("nada em comentário, texto, coluna, palavra reservada e variável sem Definir", () => {
        const definir = "Definir Numero nX;\n";
        for (const codigo of ["@ n|X @", "/* n|X */", 'aT = "n|X";', "Cur_X.n|X = 1;", "nX|@ x @ = 1;", "n|Y = 1;", "S|e (nX = 1)", "|"])
            assert.strictEqual(informacao(definir + codigo), undefined, codigo);
        assert.strictEqual(informacao(definir + "nX| = 1;"), "Definir Numero nX");
    });
});
