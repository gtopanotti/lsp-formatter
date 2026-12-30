import * as assert from "assert";
import { achar_chamada } from "../../sintaxe/chamada";
import { ler_tokens } from "../../sintaxe/tokens";

/* "nome:parâmetro" da chamada em que está o cursor ("|"), com e sem o que vem depois dele */
function chamada(fonte: string) {
    const offset = fonte.indexOf("|");
    assert.ok(offset >= 0);
    const ler = (texto: string) => {
        const achada = achar_chamada(ler_tokens(texto), offset);
        return achada && `${achada.funcao.texto}:${achada.parametro}${achada.declaracao ? " declaração" : ""}`;
    };
    const inteira = ler(fonte.replace("|", ""));
    assert.strictEqual(ler(fonte.slice(0, offset)), inteira, "cortado no cursor: " + fonte);
    return inteira;
}

suite("Chamada em que o cursor está", () => {
    test("o parâmetro ativo", () => {
        assert.strictEqual(chamada("Fazer(|);"), "Fazer:0");
        assert.strictEqual(chamada("Fazer(nA|, nB);"), "Fazer:0");
        assert.strictEqual(chamada("Fazer(nA,| nB);"), "Fazer:1");
        assert.strictEqual(chamada("Fazer(nA, nB|);"), "Fazer:1");
        assert.strictEqual(chamada("Fazer(nA, , |);"), "Fazer:2");
        assert.strictEqual(chamada("Fazer (nA,\n    nB,\n    |"), "Fazer:2");
    });

    test("fora dos parênteses não há chamada", () => {
        assert.strictEqual(chamada("Faz|er(nA);"), undefined);
        assert.strictEqual(chamada("Fazer(nA)|;"), undefined);
        assert.strictEqual(chamada("Fazer(nA); |"), undefined);
        assert.strictEqual(chamada("nX = (nA + |"), undefined);
        assert.strictEqual(chamada("|"), undefined);
    });

    test("chamada dentro de chamada: vale a mais de dentro", () => {
        assert.strictEqual(chamada("Fora(nA, Dentro(nB, |nC), nD);"), "Dentro:1");
        assert.strictEqual(chamada("Fora(nA, Dentro(nB, nC)|, nD);"), "Fora:1");
        assert.strictEqual(chamada("Fora(nA, Dentro(nB, nC), |nD);"), "Fora:2");
        assert.strictEqual(chamada("Se (Fora((nA + nB) * 2, (|nC)) = 1)"), "Fora:1");
        assert.strictEqual(chamada("Fora(tX[nA], tX[|nB], nC);"), "Fora:1");
    });

    test("vírgula e parêntese de texto e de comentário não contam", () => {
        assert.strictEqual(chamada('Fazer("a, b(", |nB);'), "Fazer:1");
        assert.strictEqual(chamada('Fazer(nA, "x, y|'), "Fazer:1");
        assert.strictEqual(chamada("Fazer(nA, @ x, y) @ |nB);"), "Fazer:1");
        assert.strictEqual(chamada("Fazer(nA, /* x,\n y) */ nB, |);"), "Fazer:2");
        assert.strictEqual(chamada("Fazer(nA, @ x, |"), "Fazer:1");
    });

    test("o comando de cima pela metade não entra", () => {
        assert.strictEqual(chamada("Fazer(nA,\nnX = |"), undefined);
        assert.strictEqual(chamada("Fazer(nA,\nSe (nX = |"), undefined);
        assert.strictEqual(chamada("Fazer(nA,\nOutra(nX, |"), "Outra:1");
        assert.strictEqual(chamada("Para (nX = 1; nX < Tam(aA, |"), "Tam:1");
        assert.strictEqual(chamada("Para (nX = 1; nX < |"), undefined);
    });

    test("nome que começa como uma palavra reservada", () => {
        assert.strictEqual(chamada("Fazer(nA, sE|"), "Fazer:1");
        assert.strictEqual(chamada("Fazer(nA, Cur_X.Fim, |"), "Fazer:2");
    });

    test("método não tem ajuda, e declaração não é chamada", () => {
        assert.strictEqual(chamada("Fora(nA, Cur_X.Metodo(|"), undefined);
        assert.strictEqual(chamada("Funcao Fazer(Numero nA, |"), "Fazer:1 declaração");
        assert.strictEqual(chamada("Definir Funcao Fazer(|"), "Fazer:0 declaração");
    });
});
