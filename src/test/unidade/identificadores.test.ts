import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { achar_identificadores, escrever_dica, escrever_titulo } from "../../sintaxe/identificadores";

const DADOS = path.join(__dirname, "..", "..", "..", "dados", "identificadores.json");

suite("Identificador de regra no nome do arquivo", () => {
    const codigos = (nome: string) => achar_identificadores(nome).map((i) => i.codigo);

    test("acha o código em qualquer lugar do nome, com qualquer separador", () => {
        for (const nome of [
            "VEN-140CNFEC01.lsp",
            "ven-140cnfec01.LSP",
            "15-VEN-140CNFEC01 - Exemplo.lsp",
            "15 - VEN - 140CNFEC01.lsp",
            "bkp - 15 - VEN-140CNFEC01- Exemplo.lsp",
            "ABC15 - VEN-140CNFEC01-Exemplo.lsp",
            "15-VEN-140CNFEC01 Ação (2).lspt",
            "regra_ven_140cnfec01_antiga.lsp",
            "VEN140CNFEC01.lsp",
        ])
            assert.deepStrictEqual(codigos(nome), ["VEN-140CNFEC01"], nome);
        assert.deepStrictEqual(codigos("VEN-140NEIMPBO.lsp"), ["VEN-140NEIMPBO"], "sem número no fim");
    });

    test("dois identificadores no nome, o segundo com ou sem o módulo", () => {
        const dois = ["VEN-140CNFEC01", "VEN-140CNFEC02"];
        assert.deepStrictEqual(codigos("15-VEN-140CNFEC01-140CNFEC02 - Exemplo.lsp"), dois);
        assert.deepStrictEqual(codigos("15 VEN-140CNFEC01 140CNFEC02.lsp"), dois);
        assert.deepStrictEqual(codigos("VEN-140CNFEC01 e VEN-140CNFEC02.lsp"), dois);
        assert.deepStrictEqual(codigos("VEN-140CNFEC01 VEN-140CNFEC01.lsp"), ["VEN-140CNFEC01"], "repetido");
    });

    test("o que só parece um código não é mostrado", () => {
        for (const nome of [
            "VEN-140CNFE01.lsp",
            "VEN-140CNFEC01X.lsp",
            "XVEN-140CNFEC01.lsp",
            "EVEN-140CNFEC01.lsp",
            "CPR-140CNFEC01.lsp",
            "140CNFEC01.lsp",
            "VEN-CONSTRUCTOR.lsp",
            "15-Regra de Exemplo - Telas.lsp",
            "Regra-Geral.lsp",
            "Rule.txt",
            "Untitled-1",
            "",
        ])
            assert.deepStrictEqual(codigos(nome), [], nome);
    });

    test("módulo, telas e endereço da ficha", () => {
        assert.deepStrictEqual(achar_identificadores("VEN-135LEIBA01.lsp"), [
            {
                codigo: "VEN-135LEIBA01",
                modulo: "Vendas",
                telas: ["F135FEC", "F135FET"],
                url:
                    "https://documentacao.senior.com.br/gestaoempresarialerp/5.10.4/identificadores_regras/" +
                    "ven_135leiba01.htm",
            },
        ]);
        // * No catálogo, a tela destes é uma frase
        for (const codigo of ["GER-000SELEF01", "VEN-120AGPED01"])
            assert.deepStrictEqual(achar_identificadores(codigo)[0].telas, [], codigo);
        // * Sem ficha, e com o endereço da ficha de outro identificador
        for (const codigo of ["VEN-140GECAN02", "CPR-440NEINF02"])
            assert.strictEqual(achar_identificadores(codigo)[0].url, undefined, codigo);
    });

    test("o título mostra até três telas, e a dica, todas", () => {
        const ficha = { codigo: "VEN-000TESTE01", modulo: "Vendas", telas: [] as string[], url: "https://exemplo" };
        const com = (...telas: string[]) => ({ ...ficha, telas });
        const ABRIR = "Abrir a ficha na documentação da Senior";
        assert.strictEqual(escrever_titulo(ficha), "VEN-000TESTE01 · Vendas");
        assert.strictEqual(escrever_titulo(com("F1")), "VEN-000TESTE01 · Vendas · tela F1");
        assert.strictEqual(escrever_titulo(com("F1", "F2", "F3")), "VEN-000TESTE01 · Vendas · telas F1, F2, F3");
        const cinco = com("F1", "F2", "F3", "F4", "F5");
        assert.strictEqual(escrever_titulo(cinco), "VEN-000TESTE01 · Vendas · telas F1, F2, F3 e mais 2");
        assert.strictEqual(escrever_dica(cinco), `${ABRIR}\nTelas: F1, F2, F3, F4, F5`);
        assert.strictEqual(escrever_dica(com("F1")), ABRIR);
        assert.strictEqual(escrever_dica({ ...ficha, url: undefined }), "A extensão não tem o endereço da ficha");
    });

    /* O catálogo de origem transcreve a documentação da Senior, e este repositório é público */
    test("o JSON só tem código, módulo, telas e endereço: nenhum texto da documentação", () => {
        const { base, modulos, identificadores, ...resto } = JSON.parse(fs.readFileSync(DADOS, "utf8"));
        assert.deepStrictEqual(resto, {});
        assert.match(base, /^https:\/\/documentacao\.senior\.com\.br\/[\w./]+\/$/);
        for (const [sigla, nome] of Object.entries<string>(modulos)) {
            assert.match(sigla, /^[A-Z]{3}$/);
            assert.match(nome, /^[\p{L} ]{5,45}$/u, sigla);
        }
        assert.ok(identificadores.length > 3000);
        for (const { codigo, telas, pagina, ...outros } of identificadores) {
            assert.deepStrictEqual(outros, {}, codigo);
            assert.match(codigo, /^[A-Z]{3}-[A-Z0-9]{7,11}$/);
            assert.ok(modulos[codigo.slice(0, 3)], codigo);
            if (telas) for (const tela of telas) assert.match(tela, /^F\d{3}[A-Z0-9]{2,3}(_[A-Z0-9]{1,4})?$/, codigo);
            if (pagina) assert.strictEqual(pagina.replace("_", "-"), codigo.toLowerCase() + ".htm");
            assert.strictEqual(achar_identificadores(codigo + ".lsp")[0]?.codigo, codigo);
        }
    });
});
