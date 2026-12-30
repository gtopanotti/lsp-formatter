#!/usr/bin/env node
/*
 * Gera dados/identificadores.json, de onde sai a ficha do identificador de regra que está no nome do
 * arquivo. O JSON vai para o git: compilar a extensão não precisa do catálogo.
 *
 * Uso:
 *   node scripts/identificadores.js <caminho/identificadores.jsonl>   (o da skill lsp-senior, em catalogo/)
 *
 * DIREITO AUTORAL: o catálogo transcreve a documentação da Senior, e este repositório é público. Daqui só
 * saem o código, o nome do módulo, os códigos das telas e o endereço da página. A finalidade não é usada, e o
 * campo da tela, que muitas vezes é uma frase, só entra quando tem só códigos.
 */
const fs = require("fs");
const path = require("path");

const DESTINO = path.join(__dirname, "..", "dados", "identificadores.json");
const BASE = "https://documentacao.senior.com.br/gestaoempresarialerp/5.10.4/identificadores_regras/";

const CODIGO = /^[A-Z]{3}-[A-Z0-9]{7,11}$/;
/* "F140GNF", "F661I8", "F301BMA_FRCR" */
const TELA = /^F\d{3}[A-Z0-9]{2,3}(_[A-Z0-9]+)?$/i;
const LIGACAO = /^(e|ou|telas?)$/i;

/* Só quando o campo não tem nada além de códigos: "F135FEC e F135FET". No meio de uma frase, a lista não é completa
 * ("ao abrir o sistema e F700CMC") ou é o contrário ("em todas as telas, exceto F120GPD"). */
function ler_telas(campo) {
    const palavras = (campo || "").split(/[\s,;.:/|\\()-]+/).filter((p) => p && !LIGACAO.test(p));
    return palavras.every((p) => TELA.test(p)) ? [...new Set(palavras.map((p) => p.toUpperCase()))] : [];
}

/* O nome da página é o código ("ven_140cnfec01.htm"). Onde não é, o catálogo aponta para a ficha de outro
 * identificador ou para uma página que não existe. */
function ler_pagina(codigo, url) {
    if (!url) return undefined;
    if (!url.startsWith(BASE)) throw new Error(`Endereço inesperado em ${codigo}: ${url}`);
    const pagina = url.slice(BASE.length);
    return pagina.replace("_", "-") === codigo.toLowerCase() + ".htm" ? pagina : undefined;
}

function ler_catalogo(arquivo) {
    const modulos = {};
    const trocadas = [];
    const linhas = fs.readFileSync(arquivo, "utf8").split(/\r?\n/).filter((l) => l.trim());
    const identificadores = linhas.map((l) => {
        const { codigo, modulo, modulo_nome, tela, url } = JSON.parse(l);
        if (!CODIGO.test(codigo) || !codigo.startsWith(modulo + "-")) throw new Error("Código inesperado: " + codigo);
        if ((modulos[modulo] = modulos[modulo] || modulo_nome) !== modulo_nome)
            throw new Error(`O módulo ${modulo} tem dois nomes: "${modulos[modulo]}" e "${modulo_nome}"`);
        const telas = ler_telas(tela);
        const pagina = ler_pagina(codigo, url);
        if (url && !pagina) trocadas.push(codigo);
        return { codigo, telas: telas.length ? telas : undefined, pagina };
    });
    return { modulos, identificadores, trocadas };
}

const catalogo = process.argv[2];
if (!catalogo) {
    console.error("Uso: node scripts/identificadores.js <caminho/identificadores.jsonl>");
    process.exit(1);
}
const { modulos, identificadores, trocadas } = ler_catalogo(catalogo);

// * Um identificador por linha, para o diff mostrar só o que mudou
const linhas = identificadores.sort((a, b) => (a.codigo < b.codigo ? -1 : 1)).map((i) => JSON.stringify(i));
fs.writeFileSync(
    DESTINO,
    `{"base":${JSON.stringify(BASE)},"modulos":${JSON.stringify(modulos)},"identificadores":[\n${linhas.join(",\n")}\n]}\n`
);

const com = (campo) => identificadores.filter((i) => i[campo]).length;
console.log(`Identificadores: ${linhas.length}; com tela: ${com("telas")}; com endereço: ${com("pagina")}`);
console.log(`Sem endereço porque o do catálogo não é o da ficha: ${trocadas.join(", ")}`);
