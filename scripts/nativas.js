#!/usr/bin/env node
/*
 * Mantém as funções nativas: a lista da gramática (padrão "support.function" em
 * syntaxes/lsp.tmLanguage.json) e as assinaturas (dados/nativas.json). Os nomes ficam em
 * scripts/nativas.txt, um por linha, e as correções de assinatura em scripts/nativas-ajustes.txt.
 *
 * Uso:
 *   node scripts/nativas.js                         regrava a gramática e o JSON a partir dos .txt
 *   node scripts/nativas.js <caminho/funcoes.jsonl> junta os nomes de um catálogo JSONL (como o
 *                                                   catalogo/funcoes.jsonl da skill lsp-senior) ao
 *                                                   nativas.txt, relê dele as assinaturas e regrava tudo
 *
 * A gramática recebe a lista como árvore de prefixos ("abrir(?:log|tela...)?"): com 1.015 nomes,
 * a alternância simples deixava a colorização 2x mais lenta no corpus; a árvore é tão rápida
 * quanto a lista antiga de 188 nomes.
 */
const fs = require("fs");
const path = require("path");
const { gerar_assinaturas } = require("./assinaturas");

const GRAMATICA = path.join(__dirname, "..", "syntaxes", "lsp.tmLanguage.json");
const LISTA = path.join(__dirname, "nativas.txt");
const PRE = String.raw`\b(?i)(`;
const SUF = String.raw`)\b`;

function arvore(palavras) {
    const raiz = {};
    for (const p of palavras) {
        let no = raiz;
        for (const c of p) no = no[c] || (no[c] = {});
        no[""] = true;
    }
    function emitir(no) {
        const filhos = Object.keys(no).filter((k) => k !== "").sort();
        if (!filhos.length) return "";
        const alts = filhos.map((k) => k + emitir(no[k]));
        let r = alts.length == 1 ? alts[0] : "(?:" + alts.join("|") + ")";
        // * A palavra pode terminar aqui: o resto vira opcional
        if (no[""]) r = (alts.length == 1 && alts[0].length == 1 ? r : "(?:" + r + ")") + "?";
        return r;
    }
    return emitir(raiz);
}

const nomes = new Set(
    fs.readFileSync(LISTA, "utf8").split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean)
);
const antes = nomes.size;

const catalogo = process.argv[2];
if (catalogo) {
    for (const l of fs.readFileSync(catalogo, "utf8").split(/\r?\n/)) {
        if (!l.trim()) continue;
        nomes.add(JSON.parse(l).nome.toLowerCase());
    }
}

const lista = [...nomes].sort();
for (const n of lista)
    if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error("Nome inválido: " + n);

const re = arvore(lista);

// * Confere que a árvore casa exatamente os mesmos nomes da lista
const simples = new RegExp("^(?:" + lista.join("|") + ")$");
const compacta = new RegExp("^" + re + "$");
for (const n of lista) if (!compacta.test(n)) throw new Error("Árvore não casa: " + n);
for (const n of lista)
    for (const t of [n.slice(0, -1), n + "x"])
        if (simples.test(t) != compacta.test(t)) throw new Error("Árvore diverge em: " + t);

const texto = fs.readFileSync(GRAMATICA, "utf8");
const padrao = /("name": "support\.function",\s*"match": )"(?:[^"\\]|\\.)*"/;
if (!padrao.test(texto)) throw new Error("Padrão support.function não encontrado na gramática");
fs.writeFileSync(GRAMATICA, texto.replace(padrao, (_, ini) => ini + JSON.stringify(PRE + re + SUF)));
fs.writeFileSync(LISTA, lista.join("\n") + "\n");

console.log(`Nativas: ${lista.length} (${lista.length - antes} novas)`);
gerar_assinaturas(nomes, catalogo);
