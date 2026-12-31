import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { achar_nativa, e_nativa_do_hcm, listar_nativas } from "../../sintaxe/nativas";

const RAIZ = path.join(__dirname, "..", "..", "..");

suite("Nativas", () => {
    test("acha pelo nome, sem diferenciar maiúsculas, com a direção dos parâmetros", () => {
        const nativa = achar_nativa("intparaalfa");
        assert.strictEqual(nativa?.nome, "IntParaAlfa");
        assert.deepStrictEqual(nativa.parametros, [
            { nome: "Num_Origem", tipo: "Numero", direcao: "entrada" },
            { nome: "Alfa_Destino", tipo: "Alfa", direcao: "saida" },
        ]);
        assert.ok(nativa.url?.startsWith("https://documentacao.senior.com.br/"));
        assert.strictEqual(achar_nativa("NaoExiste"), undefined);
        assert.strictEqual(achar_nativa("constructor"), undefined);
    });

    test("sem parâmetros é diferente de assinatura desconhecida, e direção desconhecida, de entrada", () => {
        assert.deepStrictEqual(achar_nativa("IniciarTransacao")?.parametros, []);
        assert.ok(achar_nativa("Formatar"));
        assert.strictEqual(achar_nativa("Formatar")?.parametros, undefined);
        assert.strictEqual(achar_nativa("GerarVencimento")?.parametros?.[0].direcao, undefined);
    });

    test("são as mesmas da gramática", () => {
        const lista = fs.readFileSync(path.join(RAIZ, "scripts", "nativas.txt"), "utf8").split(/\r?\n/).filter(Boolean);
        assert.deepStrictEqual(listar_nativas().map((n) => n.nome.toLowerCase()).sort(), lista.sort());
    });

    test("as que só o HCM tem ficam à parte, e só com o nome", () => {
        assert.ok(e_nativa_do_hcm("RETFUNEMP"));
        assert.ok(!e_nativa_do_hcm("IntParaAlfa") && !e_nativa_do_hcm("NaoExiste") && !e_nativa_do_hcm(""));
        const linhas = fs.readFileSync(path.join(RAIZ, "dados", "nativas-do-hcm.txt"), "utf8").split(/\r?\n/);
        const nomes = linhas.filter((l) => l && !l.startsWith("#"));
        assert.ok(nomes.length > 800);
        for (const nome of nomes) {
            assert.match(nome, /^\w+$/);
            assert.strictEqual(achar_nativa(nome), undefined, `${nome} já está no catálogo`);
        }
    });

    /* O catálogo de origem transcreve a documentação da Senior, e este repositório é público */
    test("o JSON só tem nome, parâmetros e endereço: nenhum texto da documentação", () => {
        const { base, funcoes, ...resto } = JSON.parse(
            fs.readFileSync(path.join(RAIZ, "dados", "nativas.json"), "utf8")
        );
        assert.deepStrictEqual(resto, {});
        assert.strictEqual(base, "https://documentacao.senior.com.br/");
        const parametro =
            /^(?:(?:Alfa|Numero|Data|Logico|ModoAbertura|Word|LongInt|Extended) )?(?:(?:End|\?) )?[\p{L}_][\p{L}\p{N}_]{0,29}$/u;
        for (const { nome, parametros, url, ...outros } of funcoes) {
            assert.deepStrictEqual(outros, {}, nome);
            assert.match(nome, /^\w+$/);
            if (parametros) for (const p of parametros.split(", ")) assert.match(p, parametro, nome);
            if (url) assert.match(url, /^(?:tecnologia|gestaoempresarialerp)\/[\w./%-]+\.htm$/, nome);
        }
    });
});
