const UTF8 = new TextDecoder("utf-8", { fatal: true });
const CP1252 = new TextDecoder("windows-1252");

/* O texto de um arquivo LSP, sem o BOM. Quase todos são UTF-8; o que não é UTF-8 válido é cp1252, como os
 * fontes que o ERP exporta. Aberto como UTF-8, o cp1252 mostra "�" no lugar de cada letra com acento, um
 * caractere por outro: a linha e a coluna são as mesmas nos dois. */
export function decodificar(bytes: Uint8Array): string {
    try {
        return UTF8.decode(bytes);
    } catch {
        return CP1252.decode(bytes);
    }
}
