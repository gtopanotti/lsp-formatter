#!/usr/bin/env node
/*
 * Publica uma versão nova da extensão, do teste ao envio para o GitHub. Para no primeiro
 * problema; nada é publicado se um teste falhar.
 *
 *   npm run publicar                 0.0.15 -> 0.0.16
 *   npm run publicar -- minor        0.0.15 -> 0.1.0 (ou major)
 *   npm run publicar -- --ensaio     confere e testa, mas não publica nem cria versão
 *
 * Etapas: repositório e token; compilação; lint e regras reais (scripts/corpus.js contra o
 * retrato "base"); testes no VS Code; versão, commit, tag e Marketplace (vsce); git push.
 *
 * Se falhar depois de criar a versão (rede, token), é só rodar de novo: com a tag da versão
 * atual no último commit, ele termina essa publicação em vez de subir outra versão.
 *
 * O token do Marketplace vem do .env (PAT=...), fora do git.
 */
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const RAIZ = path.join(__dirname, "..");
const RAMO = "master";
const RETRATO = "base";
const VSCODE_INSTALADO = "C:/Program Files/Microsoft VS Code/Code.exe";

const TSC = "node_modules/typescript/bin/tsc";
const ESLINT = "node_modules/eslint/bin/eslint.js";
const VSCE = "node_modules/@vscode/vsce/vsce";

function args() {
    const opt = { nivel: "patch", ensaio: false };
    for (const a of process.argv.slice(2)) {
        if (a == "--ensaio") opt.ensaio = true;
        else if (["patch", "minor", "major"].includes(a)) opt.nivel = a;
        else throw new Error("Opção desconhecida: " + a);
    }
    return opt;
}

function etapa(titulo) {
    console.log(`\n=== ${titulo}`);
}

function git(...a) {
    const r = spawnSync("git", a, { cwd: RAIZ, encoding: "utf8" });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`git ${a.join(" ")}\n${r.stderr.trim()}`);
    return r.stdout.trim();
}

/* Roda um script do node. Com "capturar", guarda a saída para mostrar depois, inteira: é o que
 * permite rodar dois ao mesmo tempo sem misturar as linhas. */
function node(a, { env = {}, capturar = false } = {}) {
    return new Promise((resolve, reject) => {
        const p = spawn(process.execPath, a, {
            cwd: RAIZ,
            env: { ...process.env, ...env },
            stdio: capturar ? ["ignore", "pipe", "pipe"] : "inherit",
        });
        const partes = [];
        if (capturar) for (const s of [p.stdout, p.stderr]) s.on("data", (d) => partes.push(d));
        p.on("error", reject);
        p.on("close", (codigo) => resolve({ codigo, saida: Buffer.concat(partes).toString("utf8") }));
    });
}

async function exigir(o_que, a, opcoes) {
    const { codigo } = await node(a, opcoes);
    if (codigo !== 0) throw new Error(`${o_que}: falhou (código ${codigo})`);
}

function versao() {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8")).version;
}

function ler_token() {
    const arq = path.join(RAIZ, ".env");
    const m = fs.existsSync(arq) && fs.readFileSync(arq, "utf8").match(/^PAT=(.+)$/m);
    if (!m || !m[1].trim()) throw new Error("Falta o token do Marketplace no .env (PAT=...)");
    return m[1].trim();
}

function conferir_repositorio() {
    const ramo = git("rev-parse", "--abbrev-ref", "HEAD");
    if (ramo != RAMO) throw new Error(`Está no ramo "${ramo}"; a publicação sai do ${RAMO}`);

    // arquivo não versionado também conta: o que está em src/ é compilado e iria no pacote
    const pendente = git("status", "--porcelain");
    if (pendente) throw new Error("Há alterações sem commit:\n" + pendente);

    git("fetch", "--quiet", "origin", RAMO);
    const atras = Number(git("rev-list", "--count", `HEAD..origin/${RAMO}`));
    if (atras) throw new Error(`O GitHub tem ${atras} commit(s) que não estão aqui; faça git pull antes`);
}

async function conferir_corpus_e_lint() {
    const [lint, corpus] = await Promise.all([
        node([ESLINT, "src", "--ext", "ts"], { capturar: true }),
        node(["scripts/corpus.js", "--comparar", RETRATO], { capturar: true }),
    ]);
    console.log(lint.saida.trim() || "Lint sem avisos");
    console.log("\n" + corpus.saida.trim());
    if (lint.codigo !== 0) throw new Error("Lint: falhou");
    if (corpus.codigo !== 0) throw new Error("Regras reais: o script falhou");

    // o corpus.js só relata; quem decide que regressão impede a publicação é este script
    const m = corpus.saida.match(/\(REGRESSÃO\): (\d+)/);
    if (!m) throw new Error("Regras reais: não achei a contagem de regressões na saída do corpus.js");
    if (m[1] != "0") throw new Error(`Regras reais: ${m[1]} arquivo(s) formatavam e agora dão erro`);
}

async function main() {
    const opt = args();

    etapa("Repositório e token");
    conferir_repositorio();
    const env = { VSCE_PAT: ler_token() };
    await exigir("Token do Marketplace", [VSCE, "verify-pat"], { env });

    const anterior = versao();
    const retomar = git("tag", "--points-at", "HEAD").split(/\r?\n/).includes("v" + anterior);
    if (retomar) console.log(`O último commit já é a versão ${anterior}: termina a publicação dela`);
    else console.log(`Versão atual: ${anterior}; vai subir (${opt.nivel})`);

    etapa("Compilação");
    await exigir("Compilação", [TSC, "-p", "./"]);
    await exigir("Conferência de tipos de src/sintaxe", [TSC, "-p", "src/sintaxe"]);

    etapa("Lint e regras reais");
    await conferir_corpus_e_lint();

    // sozinho: os testes de digitação dependem de tempo e não podem disputar o processador
    etapa("Testes no VS Code");
    const executavel =
        process.env.VSCODE_EXECUTABLE || (fs.existsSync(VSCODE_INSTALADO) ? VSCODE_INSTALADO : "");
    await exigir("Testes no VS Code", ["out/test/runTest.js"], { env: { VSCODE_EXECUTABLE: executavel } });

    if (opt.ensaio) {
        console.log("\nEnsaio concluído: tudo passou e nada foi publicado.");
        return;
    }

    etapa("Marketplace");
    const publicar = retomar
        ? [VSCE, "publish", "--skip-duplicate"]
        : [VSCE, "publish", opt.nivel, "-m", "versao %s"];
    const { codigo } = await node(publicar, { env });
    const nova = versao();
    if (codigo !== 0) {
        const criada = retomar || nova != anterior;
        throw new Error(
            `Marketplace: falhou (código ${codigo})` +
                (criada ? `\nA versão ${nova} já tem commit e tag; rode de novo para terminar.` : "")
        );
    }

    etapa("GitHub");
    try {
        git("push", "origin", RAMO, "v" + nova);
    } catch (e) {
        throw new Error(`A ${nova} está no Marketplace, mas não foi para o GitHub; rode de novo.\n${e.message}`);
    }
    console.log(`Versão ${nova} publicada e enviada ao GitHub.`);
    console.log("O Marketplace leva alguns minutos para mostrar a versão nova.");
}

main().catch((e) => {
    console.error("\nPAROU: " + e.message);
    process.exit(1);
});
