#!/usr/bin/env node
/*
 * Roda o formatador, o parser e a estrutura do código sobre as regras LSP reais do computador
 * e compara com um retrato anterior. Serve para medir o efeito de uma alteração na
 * extensão antes de publicar.
 *
 * Uso (depois de "npm run compile"; "npm run corpus -- <opções>" já compila):
 *   node scripts/corpus.js                    resumo
 *   node scripts/corpus.js --salvar base      grava o retrato em .corpus/base/
 *   node scripts/corpus.js --comparar base    compara com .corpus/base/
 *   node scripts/corpus.js --erros            lista cada arquivo que não formata ou com erro no parser
 *   node scripts/corpus.js --filtro BOLETOS   só arquivos cujo caminho contém o texto
 *
 * As pastas vêm de corpus.local.json, fora do git (caminhos com nome de cliente).
 * Cada pasta é um caminho (pega *.lsp e *.lspt) ou { "pasta", "padrao" } com a regex
 * do nome do arquivo, para os pacotes exportados do ERP (Rule.txt etc.):
 *   { "pastas": ["C:/regras", { "pasta": "C:/pacotes/Regras", "padrao": "\\.txt$" }],
 *     "ignorar": ["_rascunho"] }
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const RAIZ = path.join(__dirname, "..");
const OUT = path.join(RAIZ, "out", "parsers");
const SINTAXE = path.join(RAIZ, "out", "sintaxe");
const DIR_RETRATOS = path.join(RAIZ, ".corpus");
const TAB_SIZE = 4;

const { LSPParser } = require(path.join(OUT, "lsp", "LSPParser"));
const { unparse_global } = require(path.join(OUT, "lsp", "UnParser"));
const { conferir_divergencias } = require(path.join(OUT, "Validador"));
const { gerar_edicoes, mover_offset } = require(path.join(OUT, "gerar_edicoes"));
const { analisar } = require(path.join(SINTAXE, "analisar"));
const { imprimir_original } = require(path.join(SINTAXE, "arvore"));
const { listar_simbolos } = require(path.join(SINTAXE, "simbolos"));
const { listar_dobras } = require(path.join(SINTAXE, "dobras"));

function args() {
    const a = process.argv.slice(2);
    const opt = { salvar: null, comparar: null, erros: false, filtro: null };
    for (let i = 0; i < a.length; i++) {
        if (a[i] == "--salvar") opt.salvar = a[++i];
        else if (a[i] == "--comparar") opt.comparar = a[++i];
        else if (a[i] == "--erros") opt.erros = true;
        else if (a[i] == "--filtro") opt.filtro = a[++i];
        else throw new Error("Opção desconhecida: " + a[i]);
    }
    return opt;
}

function config() {
    const arq = path.join(RAIZ, "corpus.local.json");
    if (!fs.existsSync(arq)) {
        console.error(
            'Crie corpus.local.json na raiz: { "pastas": ["C:/caminho/das/regras"], "ignorar": ["_rascunho"] }'
        );
        process.exit(1);
    }
    const c = JSON.parse(fs.readFileSync(arq, "utf8"));
    c.ignorar = c.ignorar || ["_rascunho"];
    return c;
}

function listar(pasta, padrao, ignorar, lista = []) {
    for (const e of fs.readdirSync(pasta, { withFileTypes: true })) {
        if (e.name.startsWith(".git") || e.name == "node_modules") continue;
        if (ignorar.some((i) => e.name.includes(i))) continue;
        const p = path.join(pasta, e.name);
        if (e.isDirectory()) listar(p, padrao, ignorar, lista);
        else if (padrao.test(e.name)) lista.push(p);
    }
    return lista;
}

function ler(arquivo) {
    const b = fs.readFileSync(arquivo);
    let t = b.toString("utf8");
    if (t.includes("\uFFFD")) t = b.toString("latin1");
    if (t.charCodeAt(0) == 0xfeff) t = t.slice(1);
    return t;
}

function formatar(texto) {
    const eol = texto.includes("\r\n") ? "\r\n" : "\n";
    const ast = new LSPParser(texto).parse_toplevel();
    const saida = unparse_global(ast, eol, TAB_SIZE);
    const casados = conferir_divergencias(texto, saida);
    const edicoes = gerar_edicoes(texto, saida, casados);
    conferir_edicoes(texto, saida, edicoes);
    conferir_cursores(texto, saida, edicoes, casados);
    return { saida, edicoes };
}

/* As edições têm de reproduzir a saída e só podem mexer em espaço, maiúscula, ";", parênteses e
 * "\" de string: tirando isso, o trecho trocado é igual ao que entra no lugar. */
function conferir_edicoes(texto, saida, edicoes) {
    const essencial = (t) => t.replace(/[\s;()\\]/g, "").toUpperCase();
    let resultado = "", pos = 0;
    for (const e of edicoes) {
        const trocado = texto.slice(e.inicio, e.fim);
        if (e.inicio < pos || e.fim < e.inicio) throw new Error("Edições sobrepostas ou fora de ordem");
        if (trocado === e.texto) throw new Error("Edição que não muda nada");
        if (essencial(trocado) !== essencial(e.texto)) throw new Error("Edição mexe em mais do que devia");
        for (const p of [e.inicio, e.fim])
            if (texto[p - 1] == "\r" && texto[p] == "\n") throw new Error("Edição corta um CRLF ao meio");
        resultado += texto.slice(pos, e.inicio) + e.texto;
        pos = e.fim;
    }
    if (resultado + texto.slice(pos) !== saida) throw new Error("As edições não reproduzem a saída formatada");
}

/* O cursor antes de um caractere tem de continuar antes dele (amostra de 50 por arquivo) */
function conferir_cursores(texto, saida, edicoes, casados) {
    const passo = Math.ceil(casados.length / 50);
    for (let i = 0; i < casados.length; i += passo) {
        const [ori, fmt] = casados[i];
        if (mover_offset(edicoes, ori) !== fmt)
            throw new Error("Cursor sai do lugar ao formatar");
    }
}

/* "Esperando ponto e virgula (12:5)" -> ["Esperando ponto e virgula", "12:5"] */
function separar_erro(msg) {
    const m = String(msg).match(/^(.*?)\s*\((\d+:\d+)\)\s*$/);
    return m ? [m[1], m[2]] : [String(msg), null];
}

function hash(t) {
    return crypto.createHash("sha1").update(t).digest("hex").slice(0, 12);
}

function processar(arquivo, base) {
    const texto = ler(arquivo);
    const r = { arquivo: path.relative(base, arquivo) || arquivo, absoluto: arquivo };

    const t0 = Date.now();
    try {
        const { saida, edicoes } = formatar(texto);
        r.saida = saida;
        r.edicoes = edicoes.length;
        r.formata = "ok";
        r.hash = hash(r.saida);
        try {
            r.idempotente = formatar(r.saida).saida === r.saida;
        } catch (e) {
            r.idempotente = false;
            r.erro_2a = separar_erro(e.message)[0];
        }
    } catch (e) {
        r.formata = "erro";
        [r.erro, r.local] = separar_erro(e && e.message ? e.message : e);
    }
    r.ms = Date.now() - t0;

    try {
        ler_estrutura(texto, r);
    } catch (e) {
        r.funcoes = r.simbolos = ["!! " + e.message];
        r.erros_sintaxe = ["!! " + e.message];
        r.dobras = [];
        r.dobra_invalida = e.message;
    }
    return r;
}

/* Parser em árvore (src/sintaxe): a árvore tem de devolver o texto original, e os símbolos entram
 * como "tipo nome detalhe", com o nome da função na frente quando são declarados nela */
function ler_estrutura(texto, r) {
    const arvore = analisar(texto);
    r.ida_e_volta = imprimir_original(arvore.programa) === texto;
    r.erros_sintaxe = arvore.erros.map((e) => {
        const antes = texto.slice(0, e.inicio).split("\n");
        return `${e.mensagem} (${antes.length}:${antes[antes.length - 1].length + 1})`;
    });
    r.funcoes = [];
    r.simbolos = [];
    const anotar = (simbolos, prefixo) => {
        for (const s of simbolos) {
            if (s.tipo == "funcao") r.funcoes.push(s.nome);
            r.simbolos.push(`${prefixo}${s.tipo} ${s.nome} ${s.detalhe}`.trim());
            anotar(s.filhos, `${prefixo}${s.nome} > `);
        }
    };
    anotar(listar_simbolos(texto, arvore), "");

    const dobras = listar_dobras(texto, arvore);
    r.dobras = dobras.map((d) => `${d.tipo} ${d.inicio + 1}-${d.fim + 1}`);
    r.dobra_invalida = conferir_dobras(texto, dobras);
}

/* O VS Code aceita uma dobra por linha e não aceita dobras cruzadas. Devolve o primeiro problema. */
function conferir_dobras(texto, dobras) {
    const linhas = texto.split(/\r\n|\r|\n/).length;
    const abertas = [];
    let anterior = -1;
    for (const d of dobras) {
        const onde = `(linha ${d.inicio + 1})`;
        if (d.inicio <= anterior) return `duas dobras na mesma linha ou fora de ordem ${onde}`;
        if (d.fim <= d.inicio || d.fim >= linhas) return `dobra vazia ou fora do arquivo ${onde}`;
        while (abertas.length && abertas[abertas.length - 1].fim < d.inicio) abertas.pop();
        if (abertas.length && d.fim > abertas[abertas.length - 1].fim) return `dobras cruzadas ${onde}`;
        abertas.push(d);
        anterior = d.inicio;
    }
    return undefined;
}

function resumo(res) {
    const ok = res.filter((r) => r.formata == "ok");
    const nao_idem = ok.filter((r) => !r.idempotente);
    const erros = {};
    for (const r of res.filter((r) => r.formata == "erro"))
        erros[r.erro] = (erros[r.erro] || 0) + 1;

    const pct = (n) => ((100 * n) / res.length).toFixed(1) + "%";
    console.log(`Arquivos: ${res.length}`);
    console.log(`Formata:  ${ok.length} (${pct(ok.length)})`);
    console.log(`Erro:     ${res.length - ok.length} (${pct(res.length - ok.length)})`);
    console.log(`Formatar de novo muda o texto: ${nao_idem.length}`);
    const n_edicoes = ok.map((r) => r.edicoes).sort((a, b) => a - b);
    console.log(
        `Edições por arquivo: mediana ${n_edicoes[n_edicoes.length >> 1] || 0}, ` +
            `máximo ${n_edicoes[n_edicoes.length - 1] || 0}, já formatados ${n_edicoes.filter((n) => !n).length}`
    );
    const total = (campo) => res.reduce((s, r) => s + r[campo].length, 0);
    console.log(`Funções na estrutura: ${total("funcoes")}; com variáveis, cursores e rótulos: ${total("simbolos")}`);
    console.log(
        `Parser em árvore: ${res.filter((r) => r.erros_sintaxe.length).length} arquivo(s) com erro, ` +
            `${res.filter((r) => !r.ida_e_volta).length} em que a árvore não devolve o texto original`
    );
    const invalidas = res.filter((r) => r.dobra_invalida);
    console.log(`Dobras: ${total("dobras")}; ${invalidas.length} arquivo(s) com dobra inválida`);
    for (const r of invalidas.slice(0, 10)) console.log(`  ${r.arquivo}: ${r.dobra_invalida}`);
    const lentos = res.filter((r) => r.ms > 1000);
    if (lentos.length) console.log(`Mais de 1 s: ${lentos.map((r) => r.arquivo).join(", ")}`);

    console.log("\nErros por mensagem:");
    for (const [m, n] of Object.entries(erros).sort((a, b) => b[1] - a[1]))
        console.log(`  ${String(n).padStart(4)}  ${m}`);
}

function salvar(nome, res) {
    const dir = path.join(DIR_RETRATOS, nome);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, "fmt"), { recursive: true });
    const indice = res.map((r, i) => {
        const { saida, absoluto, ...resto } = r;
        if (saida !== undefined) {
            resto.fmt = `fmt/${String(i).padStart(4, "0")}.lsp`;
            fs.writeFileSync(path.join(dir, resto.fmt), saida);
        }
        resto.absoluto = absoluto;
        return resto;
    });
    fs.writeFileSync(path.join(dir, "indice.json"), JSON.stringify(indice, null, 1));
    console.log(`\nRetrato gravado em ${path.relative(RAIZ, dir)}`);
}

function comparar(nome, res) {
    const dir = path.join(DIR_RETRATOS, nome);
    const indice = JSON.parse(fs.readFileSync(path.join(dir, "indice.json"), "utf8"));
    const antes = new Map(indice.map((r) => [r.absoluto, r]));
    const dir_atual = path.join(DIR_RETRATOS, "_atual");
    fs.rmSync(dir_atual, { recursive: true, force: true });
    fs.mkdirSync(dir_atual, { recursive: true });

    const regrediu = [], corrigiu = [], erro_mudou = [], saida_mudou = [], estrutura = [];
    const simbolos = [], sintaxe = [], dobras = [];
    const novos = [];
    for (const r of res) {
        const a = antes.get(r.absoluto);
        if (!a) {
            novos.push(r.arquivo);
            continue;
        }
        antes.delete(r.absoluto);
        if (a.formata == "ok" && r.formata == "erro") regrediu.push(`${r.arquivo}: ${r.erro} (${r.local})`);
        else if (a.formata == "erro" && r.formata == "ok") corrigiu.push(r.arquivo);
        else if (a.formata == "erro" && a.erro != r.erro)
            erro_mudou.push(`${r.arquivo}: "${a.erro}" -> "${r.erro}"`);
        else if (a.formata == "ok" && a.hash != r.hash) {
            const novo = path.join(dir_atual, path.basename(a.fmt));
            fs.writeFileSync(novo, r.saida);
            saida_mudou.push(`${r.arquivo}\n      git diff --no-index "${path.join(dir, a.fmt)}" "${novo}"`);
        }
        const fa = (a.funcoes || []).join(","), fr = r.funcoes.join(",");
        if (fa != fr) {
            const sai = a.funcoes.filter((f) => !r.funcoes.includes(f));
            const entra = r.funcoes.filter((f) => !a.funcoes.includes(f));
            estrutura.push(`${r.arquivo}: -[${sai}] +[${entra}]`);
        }
        // * Retratos antigos não têm estes campos
        const trocas = (campo, lista) => {
            if (!a[campo] || a[campo].join("\n") == r[campo].join("\n")) return;
            const sai = a[campo].filter((s) => !r[campo].includes(s));
            const entra = r[campo].filter((s) => !a[campo].includes(s));
            lista.push(`${r.arquivo}: -[${sai.slice(0, 5).join("; ")}] +[${entra.slice(0, 5).join("; ")}]`);
        };
        trocas("simbolos", simbolos);
        trocas("erros_sintaxe", sintaxe);
        trocas("dobras", dobras);
    }

    const bloco = (titulo, lista) => {
        console.log(`\n${titulo}: ${lista.length}`);
        for (const l of lista.slice(0, 30)) console.log("  " + l);
        if (lista.length > 30) console.log(`  ... e mais ${lista.length - 30}`);
    };
    console.log(`\n=== Comparação com o retrato "${nome}" ===`);
    bloco("Formatava e agora dá erro (REGRESSÃO)", regrediu);
    bloco("Dava erro e agora formata", corrigiu);
    bloco("Continua com erro, mensagem diferente", erro_mudou);
    bloco("Formata, mas a saída mudou (revisar o diff)", saida_mudou);
    bloco("Funções na estrutura mudaram", estrutura);
    bloco("Símbolos na estrutura mudaram (até 5 por arquivo)", simbolos);
    bloco("Erros do parser em árvore mudaram (até 5 por arquivo)", sintaxe);
    bloco("Dobras mudaram (até 5 por arquivo)", dobras);
    if (novos.length) bloco("Arquivos novos no corpus", novos);
    if (antes.size) bloco("Arquivos que sumiram do corpus", [...antes.values()].map((r) => r.arquivo));
}

function main() {
    const opt = args();
    const cfg = config();
    let arquivos = [];
    for (const item of cfg.pastas) {
        const pasta = typeof item == "string" ? item : item.pasta;
        const padrao = new RegExp(typeof item == "string" ? "\\.lspt?$" : item.padrao, "i");
        if (!fs.existsSync(pasta)) {
            console.error("Pasta não encontrada: " + pasta);
            continue;
        }
        arquivos.push(...listar(pasta, padrao, cfg.ignorar).map((a) => [a, path.dirname(pasta)]));
    }
    if (opt.filtro) arquivos = arquivos.filter(([a]) => a.includes(opt.filtro));

    const res = arquivos.map(([a, base]) => processar(a, base));
    resumo(res);

    if (opt.erros) {
        console.log("\nArquivos com erro:");
        for (const r of res.filter((r) => r.formata == "erro"))
            console.log(`  ${r.arquivo} (${r.local}): ${r.erro}`);
        console.log("\nFormatam, mas formatar de novo muda o texto:");
        for (const r of res.filter((r) => r.formata == "ok" && !r.idempotente))
            console.log(`  ${r.arquivo}${r.erro_2a ? ": " + r.erro_2a : ""}`);
        console.log("\nCom erro no parser em árvore:");
        for (const r of res.filter((r) => r.erros_sintaxe.length || !r.ida_e_volta))
            console.log(
                `  ${r.arquivo}: ${r.erros_sintaxe.length} erro(s), ${r.erros_sintaxe[0] || ""}` +
                    (r.ida_e_volta ? "" : "; NÃO DEVOLVE O TEXTO ORIGINAL")
            );
    }
    if (opt.comparar) comparar(opt.comparar, res);
    if (opt.salvar) salvar(opt.salvar, res);
}

main();
