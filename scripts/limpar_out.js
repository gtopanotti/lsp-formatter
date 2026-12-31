#!/usr/bin/env node
/*
 * Tira do out/ o que não vem do src/ atual. O tsc só grava, nunca apaga: o que sobra de um arquivo apagado
 * ou renomeado iria no .vsix, e o teste apagado continuaria rodando.
 *
 * Roda sempre antes do tsc, que logo depois grava de novo tudo o que vem do src/. Só tira a sobra, e não o
 * out/ inteiro: a extensão aberta com F5 lê essa pasta, e uma compilação que não chega ao fim a deixaria vazia.
 */
const fs = require("fs");
const path = require("path");

/* Tudo o que há na pasta, com o caminho a partir dela; cada pasta vem depois do que tem dentro. Link e junção
 * vêm como um item só: nunca se olha o que há do outro lado. */
function listar(pasta) {
    return fs.readdirSync(pasta, { withFileTypes: true }).flatMap((d) => {
        const dentro = d.isDirectory() ? listar(path.join(pasta, d.name)) : [];
        return [...dentro.map((i) => ({ ...i, nome: path.join(d.name, i.nome) })), { nome: d.name, pasta: d.isDirectory() }];
    });
}

/* Devolve o que tirou. Se não consegue tirar algo, lança o erro, e a compilação não começa. */
function limpar_out(raiz) {
    // lido primeiro: sem o src/ dá erro aqui, antes de apagar qualquer coisa
    const do_src = new Set();
    for (const { nome, pasta } of listar(path.join(raiz, "src"))) {
        if (pasta) do_src.add(nome);
        else if (nome.endsWith(".ts")) for (const fim of [".js", ".js.map"]) do_src.add(nome.slice(0, -3) + fim);
    }

    const out = path.join(raiz, "out");
    const existe = fs.lstatSync(out, { throwIfNoEntry: false });
    if (!existe) return [];
    if (!existe.isDirectory()) throw new Error(`${out} não é uma pasta de verdade (link ou junção?); nada foi apagado`);

    // o nome tem de ser igual até nas maiúsculas: "Foo.js" de um "foo.ts" seria achado aqui, e não no Linux
    const sobras = listar(out).filter(({ nome }) => !do_src.has(nome));
    for (const { nome, pasta } of sobras) {
        if (pasta) fs.rmdirSync(path.join(out, nome));
        else fs.unlinkSync(path.join(out, nome));
    }
    return sobras.map(({ nome }) => nome);
}

module.exports = { limpar_out };

if (require.main === module) {
    try {
        for (const nome of limpar_out(path.join(__dirname, "..")))
            console.log(`Tirado do out/, porque não vem do src/: ${nome}`);
    } catch (e) {
        console.error(`Não consegui limpar o out/, e por isso não compilei: ${e.message}`);
        process.exit(1);
    }
}
