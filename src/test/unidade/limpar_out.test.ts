import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

// * O script fica fora do src/ e do pacote; o caminho parte de out/test/unidade
const { limpar_out } = require("../../../scripts/limpar_out.js") as { limpar_out: (raiz: string) => string[] };

suite("Limpeza do out/ antes de compilar", () => {
    let raiz: string;

    const gravar = (...arquivos: string[]) => {
        for (const a of arquivos) {
            fs.mkdirSync(path.dirname(path.join(raiz, a)), { recursive: true });
            fs.writeFileSync(path.join(raiz, a), "");
        }
    };
    const existe = (a: string) => fs.existsSync(path.join(raiz, a));
    /* O que a limpeza tirou, em ordem alfabética e com "/" */
    const limpar = () => limpar_out(raiz).map((a) => a.replace(/\\/g, "/")).sort();

    setup(() => {
        raiz = fs.mkdtempSync(path.join(os.tmpdir(), "limpar-out-"));
        gravar("src/a.ts", "src/pasta/b.ts", "out/a.js", "out/a.js.map", "out/pasta/b.js", "out/pasta/b.js.map");
    });
    teardown(() => fs.rmSync(raiz, { recursive: true, force: true }));

    test("sem sobra, não tira nada", () => {
        assert.deepStrictEqual(limpar(), []);
        assert.ok(existe("out/a.js") && existe("out/pasta/b.js.map"));
    });

    test("tira o que não tem fonte, também em subpasta, e a pasta que ficou vazia", () => {
        gravar("out/velho.js", "out/velho.js.map", "out/pasta/velho.js", "out/outra/dentro/c.js", "out/notas.txt");
        assert.deepStrictEqual(limpar(), [
            "notas.txt",
            "outra",
            "outra/dentro",
            "outra/dentro/c.js",
            "pasta/velho.js",
            "velho.js",
            "velho.js.map",
        ]);
        assert.ok(!existe("out/outra") && existe("out/a.js") && existe("out/pasta/b.js"));
    });

    test("arquivo renomeado só nas maiúsculas é sobra", () => {
        fs.renameSync(path.join(raiz, "src/a.ts"), path.join(raiz, "src/A.ts"));
        assert.deepStrictEqual(limpar(), ["a.js", "a.js.map"]);
    });

    test("junção dentro do out/ sai, e o que há do outro lado fica", () => {
        gravar("fora/importante.js");
        fs.symlinkSync(path.join(raiz, "fora"), path.join(raiz, "out/ligacao"), "junction");
        assert.deepStrictEqual(limpar(), ["ligacao"]);
        assert.ok(!existe("out/ligacao") && existe("fora/importante.js"));
    });

    test("se o próprio out/ é uma junção, recusa e não apaga nada", () => {
        gravar("fora/importante.js");
        fs.rmSync(path.join(raiz, "out"), { recursive: true });
        fs.symlinkSync(path.join(raiz, "fora"), path.join(raiz, "out"), "junction");
        assert.throws(limpar, /não é uma pasta de verdade/);
        assert.ok(existe("fora/importante.js"));
        // o rmSync do VS Code apaga "fora" primeiro e deixa para trás, sem erro, a junção que ficou sem destino
        fs.unlinkSync(path.join(raiz, "out"));
    });

    test("sem o src/, dá erro e não apaga nada", () => {
        fs.rmSync(path.join(raiz, "src"), { recursive: true });
        assert.throws(limpar, /ENOENT/);
        assert.ok(existe("out/a.js"));
    });

    test("sem o out/, não há o que tirar", () => {
        fs.rmSync(path.join(raiz, "out"), { recursive: true });
        assert.deepStrictEqual(limpar(), []);
    });
});
