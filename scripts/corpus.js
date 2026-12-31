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
 *   node scripts/corpus.js --avisos linhaLonga  lista cada aviso de uma regra (src/sintaxe/regras.ts)
 *   node scripts/corpus.js --filtro BOLETOS   só arquivos cujo caminho contém o texto
 *   node scripts/corpus.js --novo             formatador novo contra o atual, arquivo a arquivo
 *   node scripts/corpus.js --novo --sem-tempos  o mesmo, em um terço do tempo, sem medir quanto cada um leva
 *   node scripts/corpus.js --sem-sql          "lsp.formatarSql" desligada contra ligada, nos dois formatadores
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
const os = require("os");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

const RAIZ = path.join(__dirname, "..");
const OUT = path.join(RAIZ, "out", "parsers");
const SINTAXE = path.join(RAIZ, "out", "sintaxe");
const DIR_RETRATOS = path.join(RAIZ, ".corpus");
const TAB_SIZE = 4;

/* O formatador que se mede é o que o usuário recebe: o padrão de "lsp.formatador" */
const FORMATADOR_PADRAO = require(path.join(RAIZ, "package.json")).contributes.configuration.properties["lsp.formatador"].default;

const formatadores = require(path.join(OUT, "formatar"));
const { gerar_edicoes, mover_offset } = require(path.join(OUT, "gerar_edicoes"));
const { analisar } = require(path.join(SINTAXE, "analisar"));
const { e_no, imprimir_original, percorrer } = require(path.join(SINTAXE, "arvore"));
const { ler_tokens } = require(path.join(SINTAXE, "tokens"));
const { listar_simbolos } = require(path.join(SINTAXE, "simbolos"));
const { listar_dobras } = require(path.join(SINTAXE, "dobras"));
const { listar_avisos } = require(path.join(SINTAXE, "avisos"));
const { REGRAS } = require(path.join(SINTAXE, "regras"));
const { quais_estao_implementadas } = require(path.join(SINTAXE, "funcoes_implementadas"));

/* Conta também as regras que vêm desligadas */
const TODAS_AS_REGRAS = Object.fromEntries(Object.keys(REGRAS).map((regra) => [regra, true]));

function args() {
    const a = process.argv.slice(2);
    const opt = { salvar: null, comparar: null, erros: false, avisos: null, filtro: null };
    Object.assign(opt, { novo: false, sem_tempos: false, sem_sql: false });
    for (let i = 0; i < a.length; i++) {
        if (a[i] == "--salvar") opt.salvar = a[++i];
        else if (a[i] == "--comparar") opt.comparar = a[++i];
        else if (a[i] == "--erros") opt.erros = true;
        else if (a[i] == "--avisos") opt.avisos = a[++i];
        else if (a[i] == "--filtro") opt.filtro = a[++i];
        else if (a[i] == "--novo") opt.novo = true;
        else if (a[i] == "--sem-tempos") opt.sem_tempos = true;
        else if (a[i] == "--sem-sql") opt.sem_sql = true;
        else throw new Error("Opção desconhecida: " + a[i]);
    }
    if (opt.avisos !== null && !(opt.avisos in REGRAS))
        throw new Error("Regra desconhecida em --avisos. As que existem: " + Object.keys(REGRAS).join(", "));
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

function cronometrar(texto, formatador, formatar_sql = true) {
    const eol = texto.includes("\r\n") ? "\r\n" : "\n";
    const inicio = process.hrtime.bigint();
    const { texto: saida, casados } = formatadores.formatar(formatador, texto, eol, TAB_SIZE, { formatar_sql });
    return { saida, casados, ms: Number(process.hrtime.bigint() - inicio) / 1e6 };
}

function formatar(texto, formatador = FORMATADOR_PADRAO, formatar_sql = true) {
    const { saida, casados } = cronometrar(texto, formatador, formatar_sql);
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
        ler_estrutura(texto, r, arquivo, base);
    } catch (e) {
        r.funcoes = r.simbolos = ["!! " + e.message];
        r.erros_sintaxe = ["!! " + e.message];
        r.dobras = [];
        r.dobra_invalida = e.message;
        r.avisos = [];
    }
    return r;
}

/* O mesmo que chamar a tarefa (ver TAREFAS) para um arquivo por vez, na mesma ordem, dividido entre algumas threads:
 * cada arquivo não depende dos outros. A divisão é intercalada para os arquivos grandes, que são vizinhos, não caírem
 * na mesma. */
async function processar_todos(arquivos, tarefa) {
    const threads = Math.max(1, Math.min(4, os.cpus().length >> 1));
    const res = new Array(arquivos.length);
    const rodar = (parte) =>
        new Promise((ok, falhou) => {
            const minha = arquivos.map((_, i) => i).filter((i) => i % threads == parte);
            const w = new Worker(__filename, { workerData: { tarefa, arquivos: minha.map((i) => arquivos[i]) } });
            let recebido = false;
            w.on("message", (lista) => {
                lista.forEach((r, k) => (res[minha[k]] = r));
                recebido = true;
            });
            w.on("error", falhou);
            w.on("exit", (codigo) =>
                recebido ? ok() : falhou(new Error("Uma thread do corpus terminou sem resultado: " + codigo))
            );
        });
    await Promise.all(Array.from({ length: threads }, (_, parte) => rodar(parte)));
    return res;
}

/* Parser em árvore (src/sintaxe): a árvore tem de devolver o texto original, e os símbolos entram
 * como "tipo nome detalhe", com o nome da função na frente quando são declarados nela */
function ler_estrutura(texto, r, arquivo, base) {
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

    const avisos = listar_avisos(texto, arvore, TODAS_AS_REGRAS);
    const de_fora = new Set(avisos.flatMap((a) => a.funcao_de_fora || []));
    const existem = procurar_nas_pastas(arquivo, base, de_fora);
    const valem = avisos.filter((a) => !existem.has(a.funcao_de_fora));
    r.avisos = valem.map(({ codigo, mensagem, inicio, fim }) => ({
        regra: codigo,
        linha: texto.slice(0, inicio).split("\n").length,
        trecho: texto.slice(inicio, fim).split(/[\r\n]/)[0],
        mensagem,
    }));
}

/* Das funções procuradas, as que estão implementadas na pasta do arquivo ou nas de cima, até a do corpus: onde a
 * extensão procura (src/busca_do_corpo.ts) antes de acusar uma função que não está no arquivo */
function procurar_nas_pastas(arquivo, base, procuradas) {
    const existem = new Set();
    const extensao = path.extname(arquivo).toLowerCase();
    for (let pasta = path.dirname(arquivo); procuradas.size > existem.size && pasta.length > base.length; ) {
        for (const e of fs.readdirSync(pasta, { withFileTypes: true })) {
            const outro = path.join(pasta, e.name);
            if (e.isDirectory() || path.extname(e.name).toLowerCase() != extensao || outro == arquivo) continue;
            for (const nome of quais_estao_implementadas(ler(outro), procuradas)) existem.add(nome);
        }
        pasta = path.dirname(pasta);
    }
    return existem;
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
    console.log(`Formatador: ${FORMATADOR_PADRAO}`);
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
    console.log("Avisos por regra:");
    for (const [regra, ligada] of Object.entries(REGRAS)) {
        const com = res.map((r) => r.avisos.filter((a) => a.regra == regra).length).filter((n) => n);
        const quantos = String(com.reduce((s, n) => s + n, 0)).padStart(6);
        console.log(`${quantos} em ${com.length} arquivo(s): ${regra}${ligada ? "" : " (vem desligada)"}`);
    }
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

/* Os avisos de "lista" que não estão em "outra". A linha não conta, nem a que é citada na mensagem: os
 * arquivos do corpus são editados e ela muda sozinha. */
function avisos_a_mais(lista, outra) {
    const chave = ({ regra, trecho, mensagem }) => [regra, trecho, mensagem.replace(/linha \d+/, "")].join("\n");
    const vezes = new Map();
    for (const a of outra) vezes.set(chave(a), (vezes.get(chave(a)) || 0) + 1);
    return lista.filter((a) => {
        const restam = vezes.get(chave(a)) || 0;
        vezes.set(chave(a), restam - 1);
        return restam <= 0;
    });
}

function descrever_aviso({ arquivo, linha, regra, mensagem }) {
    return `${arquivo}:${linha} ${regra}: ${mensagem}`;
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
    const apareceram = [], sumiram = [];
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
        if (a.avisos) {
            const anotar = (lista) => (aviso) => lista.push({ arquivo: r.arquivo, ...aviso });
            avisos_a_mais(r.avisos, a.avisos).forEach(anotar(apareceram));
            avisos_a_mais(a.avisos, r.avisos).forEach(anotar(sumiram));
        }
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
    const bloco_de_avisos = (titulo, avisos) => {
        const por_regra = {};
        for (const { regra } of avisos) por_regra[regra] = (por_regra[regra] || 0) + 1;
        const contagem = Object.entries(por_regra).map(([regra, n]) => `${regra} ${n}`).join(", ");
        bloco(titulo + (contagem && ` (${contagem})`), avisos.map(descrever_aviso));
    };
    bloco_de_avisos("Avisos que apareceram", apareceram);
    bloco_de_avisos("Avisos que sumiram", sumiram);
    if (novos.length) bloco("Arquivos novos no corpus", novos);
    if (antes.size) bloco("Arquivos que sumiram do corpus", [...antes.values()].map((r) => r.arquivo));
}

// * Formatador novo contra o atual (--novo)

/* A estrutura do código: os nós e tokens da árvore, na ordem, com a quantidade de filhos de cada nó. O ";"
 * fica de fora, porque o formatador pode acrescentar, e o conteúdo dos textos quem confere é o formatador. */
function forma(texto) {
    const partes = [];
    percorrer(analisar(texto).programa, (e) => {
        if (e_no(e)) partes.push(e.tipo + e.filhos.filter((f) => e_no(f) || f.valor != ";").length);
        else if (e.valor != ";") partes.push(e.tipo == "texto" ? '""' : e.valor);
    });
    return partes.join(" ");
}

/* Tokens e comentários, com o espaço que vem antes de cada um */
function pedacos(texto) {
    const lista = [];
    let espaco = "";
    for (const tok of ler_tokens(texto)) {
        for (const e of tok.antes) {
            if (e.tipo == "espaco") espaco += e.texto;
            else {
                lista.push({ texto: e.texto, tipo: e.tipo, espaco });
                espaco = "";
            }
        }
        lista.push({ texto: tok.texto, tipo: tok.tipo, espaco });
        espaco = "";
    }
    return lista;
}

/* O que muda da saída do atual para a do novo: quantas vezes cada categoria aparece e a linha da primeira.
 * Token diferente cai em "outra", e aí a comparação para. */
function classificar(atual, novo) {
    const a = pedacos(atual), b = pedacos(novo);
    const achados = {};
    let linha = 1;
    const anotar = (categoria) => {
        achados[categoria] = achados[categoria] || { vezes: 0, linha };
        achados[categoria].vezes++;
    };
    for (let i = 0, j = 0; i < a.length || j < b.length; i++, j++) {
        const passar = () => (linha += (b[j].espaco + b[j].texto).split("\n").length - 1);
        while (b[j] && "()".includes(b[j].texto) && (!a[i] || a[i].texto != b[j].texto)) {
            if (b[j].texto == "(") anotar("o atual tira os parênteses dobrados");
            passar();
            j++;
        }
        if (!a[i] || !b[j]) {
            if (a[i] || b[j]) anotar("outra");
            break;
        }
        const sem_quebra = (t) => t.replace(/[\s\\]+/g, "");
        const quebras = (t) => t.split("\n").length - 1;
        if (a[i].texto != b[j].texto) {
            if (a[i].tipo != "texto" || b[j].tipo != "texto") {
                anotar("outra");
                break;
            }
            if (/\\[^\S\n]*@/.test(b[j].texto)) anotar('o atual põe outra "\\" depois do comentário no fim da linha do texto');
            else if (sem_quebra(a[i].texto) == sem_quebra(b[j].texto) && quebras(a[i].texto) < quebras(b[j].texto))
                anotar("o atual apaga a última linha do texto quando ela só tem espaço");
            else anotar("outro texto entre aspas");
        } else if (quebras(a[i].espaco) != quebras(b[j].espaco)) anotar("quebra de linha");
        else if (a[i].espaco != b[j].espaco) anotar("indentação ou espaço");
        passar();
    }
    return achados;
}

/* Os dois formatadores num arquivo. As saídas só voltam se forem diferentes: são elas que se grava para o diff. */
function comparar_formatadores(arquivo, base) {
    const tentar = (texto, formatador) => {
        try {
            return formatar(texto, formatador);
        } catch (e) {
            return { erro: e.message };
        }
    };
    const texto = ler(arquivo);
    const atual = tentar(texto, "atual");
    const novo = tentar(texto, "novo");
    const r = { nome: path.relative(base, arquivo) || arquivo, erro_atual: atual.erro, erro_novo: novo.erro };
    if (novo.erro) return r;

    const de_novo = tentar(novo.saida, "novo");
    r.instavel = de_novo.saida !== novo.saida;
    r.erro_de_novo = de_novo.erro;
    r.estrutura_mudou = analisar(novo.saida).erros.length > 0 || forma(texto) != forma(novo.saida);
    if (!atual.erro && atual.saida !== novo.saida)
        r.diferenca = { atual: atual.saida, novo: novo.saida, categorias: classificar(atual.saida, novo.saida) };
    return r;
}

/* Quanto cada formatador leva por texto, um de cada vez e sem mais nada rodando: medido em 2026-12-31, uma única thread
 * trabalhando ao lado já aumenta os tempos em 5% a 10%, e quatro, em 15% a 40%. Quem não formata conta zero. */
function medir_formatadores(textos) {
    const tempos = { atual: [], novo: [] };
    for (const texto of textos) {
        for (const formatador of ["atual", "novo"]) {
            let ms = 0;
            try {
                ms = cronometrar(texto, formatador).ms;
            } catch {}
            tempos[formatador].push(ms);
        }
    }
    return tempos;
}

async function comparar_com_o_novo(arquivos, sem_tempos) {
    const dir = path.join(DIR_RETRATOS, "_novo");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });

    const comparacao = processar_todos(arquivos, "comparar_formatadores");
    // * Enquanto as threads trabalham, esta lê os arquivos; só mede depois que elas terminam
    const textos = sem_tempos ? [] : arquivos.map(([arquivo]) => ler(arquivo));
    const comparados = await comparacao;
    const tempos = medir_formatadores(textos);

    const iguais = [], so_novo = [], so_atual = [], nenhum = [], instavel = [], estrutura = [];
    const categorias = {};
    let diferentes = 0;
    comparados.forEach(({ nome, erro_atual, erro_novo, erro_de_novo, diferenca, ...r }, i) => {
        if (erro_novo) {
            (erro_atual ? nenhum : so_atual).push(`${nome}: ${erro_novo}`);
            return;
        }
        if (r.instavel) instavel.push(`${nome}${erro_de_novo ? ": " + erro_de_novo : ""}`);
        if (r.estrutura_mudou) estrutura.push(nome);

        if (erro_atual) so_novo.push(`${nome}: ${erro_atual}`);
        else if (!diferenca) iguais.push(nome);
        else {
            diferentes++;
            const gravar = (formatador) => {
                const p = path.join(dir, `${String(i).padStart(4, "0")}.${formatador}.lsp`);
                fs.writeFileSync(p, diferenca[formatador]);
                return p;
            };
            const diff = `git diff --no-index "${gravar("atual")}" "${gravar("novo")}"`;
            for (const [c, { vezes, linha }] of Object.entries(diferenca.categorias))
                (categorias[c] = categorias[c] || []).push(`${nome}: ${vezes}x, a primeira na linha ${linha}\n      ${diff}`);
        }
    });

    const bloco = (titulo, lista, limite = 30) => {
        console.log(`\n${titulo}: ${lista.length}`);
        for (const l of lista.slice(0, limite)) console.log("  " + l);
        if (lista.length > limite) console.log(`  ... e mais ${lista.length - limite}`);
    };
    const soma = (l) => l.reduce((s, n) => s + n, 0).toFixed(0);
    const maior = (l) => l.reduce((m, n) => Math.max(m, n), 0).toFixed(0);
    const total = arquivos.length;
    console.log(`Arquivos: ${total}`);
    console.log(`Formatam no atual: ${iguais.length + diferentes + so_atual.length}; no novo: ${iguais.length + diferentes + so_novo.length}`);
    console.log(`Saída idêntica: ${iguais.length}; diferente: ${diferentes}`);
    if (!sem_tempos) for (const f of ["atual", "novo"]) console.log(`Tempo do ${f}: ${soma(tempos[f])} ms no total, ${maior(tempos[f])} ms no pior arquivo`);
    bloco("Formatam no atual e não no novo", so_atual);
    bloco("Formatam só no novo", so_novo, 60);
    bloco("Não formatam em nenhum", nenhum);
    bloco("Formatar de novo com o novo muda o texto", instavel);
    bloco("A saída do novo tem outra estrutura ou erro de sintaxe", estrutura);
    console.log("\nDiferenças entre as duas saídas, por categoria (um arquivo pode estar em mais de uma):");
    if (!diferentes) console.log("  nenhuma");
    for (const [c, lista] of Object.entries(categorias).sort((x, y) => y[1].length - x[1].length)) bloco(c, lista, 15);
}

// * "lsp.formatarSql" desligada contra ligada (--sem-sql)

/* Quantas linhas do original as edições alteram. Cada edição vai de um caractere não branco ao outro: tirando o
 * que é igual nas pontas, sobra o que muda de fato. */
function linhas_alteradas(texto, edicoes) {
    const linhas = new Set();
    let pos = 0, linha = 0;
    const linha_de = (offset) => {
        for (; pos < offset; pos++) if (texto[pos] == "\n") linha++;
        return linha;
    };
    for (let { inicio, fim, texto: novo } of edicoes) {
        let de = 0, ate = novo.length;
        for (; inicio < fim && de < ate && texto[inicio] == novo[de]; inicio++) de++;
        for (; inicio < fim && de < ate && texto[fim - 1] == novo[ate - 1]; fim--) ate--;
        const primeira = linha_de(inicio);
        for (let n = linha_de(fim); n >= primeira; n--) linhas.add(n);
    }
    return linhas.size;
}

/* Os dois modos em cada formatador, para um arquivo */
function conferir_sem_sql(arquivo) {
    const texto = ler(arquivo);
    const entre_aspas = (t) => ler_tokens(t).filter((tok) => tok.tipo == "texto").map((tok) => tok.texto).join("\0");
    /* O código com o espaço entre os tokens, sem o conteúdo dos textos */
    const resto = (t) => pedacos(t).map((p) => p.espaco + (p.tipo == "texto" ? '""' : p.texto)).join("");
    const conferir = (formatador) => {
        const tentar = (t, formatar_sql) => {
            try {
                return formatar(t, formatador, formatar_sql);
            } catch (e) {
                return { erro: e.message };
            }
        };
        const ligada = tentar(texto, true);
        const desligada = tentar(texto, false);
        const r = { erro_ligada: ligada.erro, erro_desligada: desligada.erro };
        if (desligada.erro) return r;
        r.texto_mudou = entre_aspas(texto) !== entre_aspas(desligada.saida);
        r.instavel = tentar(desligada.saida, false).saida !== desligada.saida;
        if (ligada.erro) return r;
        r.resto_mudou = resto(ligada.saida) !== resto(desligada.saida);
        r.linhas_ligada = linhas_alteradas(texto, ligada.edicoes);
        r.linhas_desligada = linhas_alteradas(texto, desligada.edicoes);
        return r;
    };
    return { atual: conferir("atual"), novo: conferir("novo") };
}

async function comparar_sem_formatar_sql(arquivos) {
    const res = await processar_todos(arquivos, "conferir_sem_sql");
    console.log(`Arquivos: ${arquivos.length}`);
    for (const formatador of ["atual", "novo"]) {
        const de_cada = res.map((r, i) => ({ nome: path.relative(arquivos[i][1], arquivos[i][0]), ...r[formatador] }));
        const lista = (titulo, achados) => {
            console.log(`  ${titulo}: ${achados.length}`);
            for (const { nome, erro_ligada, erro_desligada } of achados.slice(0, 10))
                console.log(`    ${nome}${erro_ligada || erro_desligada ? ": " + (erro_ligada || erro_desligada) : ""}`);
        };
        console.log(`\nFormatador ${formatador}`);
        for (const modo of ["ligada", "desligada"]) {
            const linhas = de_cada.map((r) => r["linhas_" + modo]).filter((n) => n);
            console.log(
                `  Com a opção ${modo}, mudam ${linhas.length} arquivos e ${linhas.reduce((t, n) => t + n, 0)} linhas ` +
                    "(dos que formatam nos dois modos)"
            );
        }
        lista("Formatam com ela ligada e não desligada", de_cada.filter((r) => !r.erro_ligada && r.erro_desligada));
        lista("Formatam só com ela desligada", de_cada.filter((r) => r.erro_ligada && !r.erro_desligada));
        lista("Desligada, um texto entre aspas mudou", de_cada.filter((r) => r.texto_mudou));
        lista("Desligada, o resto do código saiu diferente", de_cada.filter((r) => r.resto_mudou));
        lista("Desligada, formatar de novo muda o texto", de_cada.filter((r) => r.instavel));
    }
}

/* O que as threads sabem fazer com um arquivo */
const TAREFAS = { processar, comparar_formatadores, conferir_sem_sql };

async function main() {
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

    if (opt.novo) return comparar_com_o_novo(arquivos, opt.sem_tempos);
    if (opt.sem_sql) return comparar_sem_formatar_sql(arquivos);

    const res = await processar_todos(arquivos, "processar");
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
    if (opt.avisos) {
        console.log(`\nAvisos da regra ${opt.avisos}:`);
        for (const { arquivo, avisos } of res)
            for (const a of avisos.filter((a) => a.regra == opt.avisos))
                console.log("  " + descrever_aviso({ arquivo, ...a }));
    }
    if (opt.comparar) comparar(opt.comparar, res);
    if (opt.salvar) salvar(opt.salvar, res);
}

if (isMainThread)
    main().catch((e) => {
        console.error(e);
        process.exit(1);
    });
else parentPort.postMessage(workerData.arquivos.map(([a, base]) => TAREFAS[workerData.tarefa](a, base)));
