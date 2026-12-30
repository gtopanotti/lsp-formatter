/*
 * Gera dados/nativas.json, de onde saem o hover, a ajuda de parâmetros e o autocomplete das funções
 * nativas. É chamado pelo scripts/nativas.js. O JSON vai para o git: compilar a extensão não precisa
 * do catálogo.
 *
 * DIREITO AUTORAL: o catálogo da skill lsp-senior transcreve a documentação da Senior, e este
 * repositório é público. Daqui só saem o nome da função, os parâmetros (nome, tipo e direção) e o
 * endereço da página. As descrições nem são lidas, e o que não tiver a forma "Tipo End nome" fica de fora.
 */
const fs = require("fs");
const path = require("path");

const DESTINO = path.join(__dirname, "..", "dados", "nativas.json");
const AJUSTES = path.join(__dirname, "nativas-ajustes.txt");
const BASE = "https://documentacao.senior.com.br/";

const TIPOS = new Map(
    ["Alfa", "Numero", "Data", "Logico", "ModoAbertura", "Word", "LongInt", "Extended"].map((t) => [t.toLowerCase(), t])
);
TIPOS.set("num", "Numero");
const NOME = /^[\p{L}_][\p{L}\p{N}_]*$/u;

function ler_tipo(palavra) {
    if (/^string\d*$/i.test(palavra)) return "Alfa";
    return TIPOS.get(palavra.toLowerCase());
}

/* "Numero end nX" -> "Numero End nX". Sem o tipo, a documentação também não diz a direção: "? nX".
 * Devolve undefined se não for um parâmetro. */
function ler_parametro(texto, sem_tipo) {
    // * Restos da página em volta do parâmetro: "' + 'Numero End V1"
    const palavras = texto.replace(/['"+]/g, " ").trim().split(/\s+/);
    const nome = palavras.pop();
    if (!NOME.test(nome) || nome.toLowerCase() === "end") return undefined;
    let tipo, direcao;
    for (const p of palavras) {
        if (/^(end|\?)$/i.test(p) && !direcao) direcao = p === "?" ? p : "End";
        else if (ler_tipo(p) && !tipo) tipo = ler_tipo(p);
        else return undefined;
    }
    if (!tipo && !direcao) direcao = sem_tipo;
    return [tipo, direcao, nome].filter(Boolean).join(" ");
}

/* O que está entre os parênteses, ou undefined se algum parâmetro não der para entender */
function ler_parametros(texto, sem_tipo) {
    if (!texto.trim()) return "";
    const lidos = texto.split(/[,;]/).map((p) => ler_parametro(p, sem_tipo));
    return lidos.includes(undefined) ? undefined : lidos.join(", ");
}

function ler_catalogo(arquivo) {
    const linhas = fs.readFileSync(arquivo, "utf8").split(/\r?\n/);
    return linhas.filter((l) => l.trim()).map((l) => {
        const { nome, assinatura, url } = JSON.parse(l);
        const entre_parenteses = /\(([^()]*)\)/.exec(assinatura || "");
        const parametros = entre_parenteses ? ler_parametros(entre_parenteses[1], "?") : undefined;
        // * Parênteses quebrariam o link no hover
        const pagina = url && url.replace(BASE, "").replace("(", "%28").replace(")", "%29");
        if (url && !/^[\w./%-]+$/.test(pagina)) throw new Error(`Endereço inesperado em ${nome}: ${url}`);
        return { nome, parametros, url: pagina || undefined };
    });
}

function ler_ajustes() {
    const linhas = fs.readFileSync(AJUSTES, "utf8").split(/\r?\n/);
    return linhas.filter((l) => l.trim() && !l.startsWith("#")).map((l) => {
        const [, nome, entre_parenteses] = /^(\w+)(?:\((.*)\))?$/.exec(l.trim()) || [];
        const parametros = entre_parenteses === undefined ? undefined : ler_parametros(entre_parenteses, "");
        if (!nome || (parametros === undefined) !== (entre_parenteses === undefined))
            throw new Error("Não entendi a linha do nativas-ajustes.txt: " + l);
        return { nome, parametros };
    });
}

/* "nomes": todas as nativas, em minúsculas. Sem o catálogo, parte do que já está no JSON. */
function gerar_assinaturas(nomes, catalogo) {
    const lidas = catalogo ? ler_catalogo(catalogo) : JSON.parse(fs.readFileSync(DESTINO, "utf8")).funcoes;
    const funcoes = new Map(lidas.map((f) => [f.nome.toLowerCase(), f]));
    for (const a of ler_ajustes()) {
        const chave = a.nome.toLowerCase();
        if (!nomes.has(chave)) throw new Error("O nativas-ajustes.txt tem uma função fora do nativas.txt: " + a.nome);
        funcoes.set(chave, { nome: a.nome, parametros: a.parametros, url: (funcoes.get(chave) || {}).url });
    }
    for (const nome of nomes) if (!funcoes.has(nome)) funcoes.set(nome, { nome });

    // * Uma função por linha, para o diff mostrar só o que mudou
    const ordenadas = [...funcoes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, f]) => f);
    const linhas = ordenadas.map((f) => JSON.stringify(f)).join(",\n");
    fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
    fs.writeFileSync(DESTINO, `{"base":${JSON.stringify(BASE)},"funcoes":[\n${linhas}\n]}\n`);

    const sem = ordenadas.filter((f) => f.parametros === undefined).map((f) => f.nome);
    console.log(`Assinaturas: ${ordenadas.length - sem.length}; sem assinatura: ${sem.length} (${sem.join(", ")})`);
}

module.exports = { gerar_assinaturas };
