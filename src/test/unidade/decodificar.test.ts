import * as assert from "assert";
import { codificacao_trocada, decodificar } from "../../decodificar";

suite("Codificação do arquivo (R1)", () => {
    const FONTE = '@ situação @\r\naX = "NÃO É VÁLIDO";\r\n';
    const utf8 = Buffer.from(FONTE, "utf8");
    const cp1252 = Buffer.from(FONTE, "latin1");

    test("lê UTF-8, com ou sem BOM, e cp1252", () => {
        const com_bom = Buffer.from("\ufeff" + FONTE, "utf8");
        for (const bytes of [utf8, com_bom, cp1252]) assert.strictEqual(decodificar(bytes), FONTE);
        assert.strictEqual(decodificar(Buffer.from([0x80, 0x96, 0x9f, 0xa0, 0x81])), "€–Ÿ\u00a0\ufffd");
    });

    test("aberto na codificação certa, ou só com ASCII: nada a dizer", () => {
        assert.strictEqual(codificacao_trocada(FONTE, utf8), undefined);
        assert.strictEqual(codificacao_trocada(FONTE, cp1252), undefined);
        for (const texto of ["", "nX = 1;\n"]) assert.strictEqual(codificacao_trocada(texto, Buffer.from(texto)), undefined);
        // * O VS Code deixa iguais as quebras de linha misturadas
        assert.strictEqual(codificacao_trocada("@ é @\n\n", Buffer.from("@ é @\r\n\n")), undefined);
    });

    test("aberto na outra: diz qual é a certa", () => {
        assert.strictEqual(codificacao_trocada(cp1252.toString("utf8"), cp1252), "Windows 1252");
        // * O "Á" em UTF-8 tem um byte que não existe no cp1252, e o VS Code mostra "�"
        const ANTES = '@ situaÃ§Ã£o @\r\naX = "NÃƒO Ã‰ VÃ\ufffdLIDO";\r\n';
        assert.strictEqual(codificacao_trocada(ANTES, utf8), "UTF-8");
    });

    test("sem certeza, nada: arquivo que já mudou ou em outra codificação", () => {
        assert.strictEqual(codificacao_trocada("@ ação antiga @", utf8), undefined);
        assert.strictEqual(codificacao_trocada("@ ação antiga @", cp1252), undefined);
        const utf16 = Buffer.from("\ufeff" + FONTE, "utf16le");
        assert.strictEqual(codificacao_trocada(FONTE, utf16), undefined);
    });
});
