const UTF8 = new TextDecoder("utf-8", { fatal: true });
const UTF8_TOLERANTE = new TextDecoder("utf-8");

/* Os bytes 0x80 a 0x9F do cp1252, em que ele difere do latin1; o "\ufffd" é o que o VS Code mostra nos cinco que não
 * existem. O TextDecoder("windows-1252") não serve: algumas versões do Node o leem como latin1. */
const SO_DO_CP1252 = "€\ufffd‚ƒ„…†‡ˆ‰Š‹Œ\ufffdŽ\ufffd\ufffd‘’“”•–—˜™š›œ\ufffdžŸ";

/* O texto de um arquivo LSP, sem o BOM. Quase todos são UTF-8; o que não é UTF-8 válido é cp1252, como os
 * fontes que o ERP exporta. Aberto como UTF-8, o cp1252 mostra "�" no lugar de cada letra com acento, um
 * caractere por outro: a linha e a coluna são as mesmas nos dois. */
export function decodificar(bytes: Uint8Array): string {
    return ler_utf8(bytes) ?? ler_cp1252(bytes);
}

/* A codificação do arquivo, se o texto aberto é o que aparece quando ele é lido na outra, com os acentos trocados. Só
 * vale na certeza: undefined se está certo ou se o texto não é nem um nem outro (ex.: UTF-16, ou o arquivo já mudou). */
export function codificacao_trocada(aberto: string, bytes: Uint8Array): "UTF-8" | "Windows 1252" | undefined {
    const e_o_aberto = (texto: string) => normalizar(texto) === normalizar(aberto);
    const utf8 = ler_utf8(bytes);
    if (utf8 === undefined) return e_o_aberto(UTF8_TOLERANTE.decode(bytes)) ? "Windows 1252" : undefined;
    return !e_o_aberto(utf8) && e_o_aberto(ler_cp1252(bytes)) ? "UTF-8" : undefined;
}

function ler_utf8(bytes: Uint8Array): string | undefined {
    try {
        return UTF8.decode(bytes);
    } catch {
        return undefined;
    }
}

function ler_cp1252(bytes: Uint8Array): string {
    const latin1 = Buffer.from(bytes).toString("latin1");
    return latin1.replace(/[\u0080-\u009f]/g, (letra) => SO_DO_CP1252[letra.charCodeAt(0) - 0x80]);
}

/* O VS Code deixa iguais as quebras de linha misturadas */
function normalizar(texto: string): string {
    return texto.replace(/\r\n?/g, "\n");
}
