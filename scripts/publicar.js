#!/usr/bin/env node
/*
 * Publica uma versão nova da extensão, do teste ao Marketplace. Para no primeiro problema; nada é
 * publicado se um teste falhar.
 *
 *   npm run publicar                 0.0.15 -> 0.0.16
 *   npm run publicar -- minor        0.0.15 -> 0.1.0 (ou major)
 *   npm run publicar -- --ensaio     confere e testa, mas não publica nem cria versão
 *   npm run publicar -- --com-token  publica daqui, com o token do .env, sem depender do GitHub
 *
 * Etapas: repositório; pacote (que compila e confere os tipos) e lint, ao mesmo tempo; regras reais
 * (scripts/corpus.js contra o retrato "base"); testes no VS Code; versão, commit e tag; envio ao GitHub.
 * A tag dispara o .github/workflows/publicar.yml, que publica no Marketplace sem token guardado; este
 * script espera ele terminar. As regras reais têm código de cliente: por isso o corpus só roda aqui.
 *
 * Se falhar depois de criar a versão, é só rodar de novo: com a tag da versão atual no último commit,
 * ele termina essa publicação em vez de subir outra versão.
 *
 * O --com-token é a reserva: lê PAT=... do .env, fora do git. Os tokens globais do Azure DevOps deixam
 * de funcionar em 27/01/2027.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const RAIZ = path.join(__dirname, "..");
const RAMO = "master";
const REPOSITORIO = "gtopanotti/lsp-formatter";
const WORKFLOW = "publicar.yml";
const RETRATO = "base";
const VSCODE_INSTALADO = "C:/Program Files/Microsoft VS Code/Code.exe";

const ESLINT = "node_modules/eslint/bin/eslint.js";
const VSCE = "node_modules/@vscode/vsce/vsce";

// a API do GitHub sem login aceita 60 consultas por hora
const INTERVALO = 15_000;
const ESPERA_COMECAR = 3 * 60_000;
const ESPERA_TERMINAR = 20 * 60_000;

function args() {
    const opt = { nivel: "patch", ensaio: false, com_token: false };
    for (const a of process.argv.slice(2)) {
        if (a == "--ensaio") opt.ensaio = true;
        else if (a == "--com-token") opt.com_token = true;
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
 * permite rodar vários ao mesmo tempo sem misturar as linhas. */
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

/* Várias conferências ao mesmo tempo. Espera todas, mostra a saída de cada uma e só passa se nenhuma falhou. */
async function exigir_todas(conferencias) {
    const feitas = await Promise.all(
        conferencias.map(async ([o_que, a, env]) => ({ o_que, ...(await node(a, { env, capturar: true })) }))
    );
    for (const { o_que, codigo, saida } of feitas)
        console.log(`--- ${o_que}: ${codigo === 0 ? "passou" : `falhou (código ${codigo})`}\n${saida.trim()}`.trim());
    const falhas = feitas.filter(({ codigo }) => codigo !== 0).map(({ o_que }) => o_que);
    if (falhas.length) throw new Error("Falhou: " + falhas.join(", "));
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

async function conferir_corpus() {
    const corpus = await node(["scripts/corpus.js", "--comparar", RETRATO], { capturar: true });
    console.log(corpus.saida.trim());
    if (corpus.codigo !== 0) throw new Error("Regras reais: o script falhou");

    // o corpus.js só relata; quem decide que regressão impede a publicação é este script
    const m = corpus.saida.match(/\(REGRESSÃO\): (\d+)/);
    if (!m) throw new Error("Regras reais: não achei a contagem de regressões na saída do corpus.js");
    if (m[1] != "0") throw new Error(`Regras reais: ${m[1]} arquivo(s) formatavam e agora dão erro`);
}

/* A execução do workflow para a tag, ou undefined se ainda não há. Sem login: o repositório é público. */
async function buscar_execucao(tag, commit) {
    const url = `https://api.github.com/repos/${REPOSITORIO}/actions/workflows/${WORKFLOW}/runs?event=push&branch=${tag}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`a API do GitHub respondeu ${r.status}`);
    return (await r.json()).workflow_runs.find((x) => x.head_sha == commit);
}

/* Espera o workflow da tag terminar. Só volta sem erro se ele publicou. */
async function acompanhar(tag) {
    const commit = git("rev-parse", "HEAD");
    const pagina = `https://github.com/${REPOSITORIO}/actions/workflows/${WORKFLOW}`;
    const inicio = Date.now();
    let visto = "";
    let falha = "";
    for (;;) {
        let x;
        try {
            x = await buscar_execucao(tag, commit);
            falha = "";
        } catch (e) {
            falha = e.message; // rede ou limite de consultas: não diz nada sobre a publicação
        }
        if (x && !visto) console.log(`Acompanhe em ${x.html_url}`);
        if (x) visto = x.html_url;
        if (x && x.status == "completed") {
            if (x.conclusion == "success") return;
            throw new Error(
                `A publicação no GitHub terminou com "${x.conclusion}": ${visto}\n` +
                    `Para repetir, use "Re-run failed jobs" nessa página e rode este comando de novo.\n` +
                    `Para publicar daqui, com o token do .env: npm run publicar -- --com-token`
            );
        }
        const passou = Date.now() - inicio;
        if (passou > (visto ? ESPERA_TERMINAR : ESPERA_COMECAR))
            throw new Error(
                (visto ? "A publicação no GitHub ainda não terminou" : `Não achei no GitHub a publicação da ${tag}`) +
                    (falha ? ` (${falha})` : "") +
                    `.\nVeja em ${visto || pagina} e rode de novo para continuar esperando.`
            );
        await new Promise((ok) => setTimeout(ok, INTERVALO));
    }
}

/* Cria a versão no package.json e no package-lock.json, o commit e a tag. */
function criar_versao(nivel) {
    // npm é um .cmd no Windows, e o Node só roda .cmd pelo shell; nada aqui vem de fora
    const r = spawnSync(`npm version ${nivel} -m "versao %s"`, { cwd: RAIZ, shell: true, stdio: "inherit" });
    if (r.status !== 0) throw new Error(`npm version: falhou (código ${r.status})`);
}

function esta_no_github(tag) {
    return git("ls-remote", "--tags", "origin", "refs/tags/" + tag) != "";
}

function terminou(nova) {
    console.log(`Versão ${nova} publicada e enviada ao GitHub.`);
    console.log("O Marketplace leva alguns minutos para mostrar a versão nova.");
}

async function main() {
    const opt = args();

    etapa("Repositório");
    conferir_repositorio();
    const env = opt.com_token ? { VSCE_PAT: ler_token() } : {};

    const anterior = versao();
    const retomar = git("tag", "--points-at", "HEAD").split(/\r?\n/).includes("v" + anterior);
    if (retomar) console.log(`O último commit já é a versão ${anterior}: termina a publicação dela`);
    else console.log(`Versão atual: ${anterior}; vai subir (${opt.nivel})`);

    // já passou por tudo e já foi enviada: só falta saber como terminou lá
    if (retomar && !opt.ensaio && !opt.com_token && esta_no_github("v" + anterior)) {
        etapa("Publicação pelo GitHub");
        await acompanhar("v" + anterior);
        terminou(anterior);
        return;
    }

    // o pacote daqui só serve de conferência (o publicado sai do GitHub) e deixa o out/ compilado para o resto
    etapa("Pacote e lint" + (opt.com_token ? ", e token do Marketplace" : ""));
    const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), "lsp-publicar-"));
    try {
        await exigir_todas([
            ["Pacote", [VSCE, "package", "--out", path.join(temporaria, "extensao.vsix")]],
            ["Lint", [ESLINT, "src", "--ext", "ts"]],
            ...(opt.com_token ? [["Token do Marketplace", [VSCE, "verify-pat"], env]] : []),
        ]);
    } finally {
        fs.rmSync(temporaria, { recursive: true, force: true });
    }

    etapa("Regras reais");
    await conferir_corpus();

    // sozinho: esperam pelo VS Code com limite de tempo, e não devem disputar o processador
    etapa("Testes no VS Code");
    const executavel =
        process.env.VSCODE_EXECUTABLE || (fs.existsSync(VSCODE_INSTALADO) ? VSCODE_INSTALADO : "");
    await exigir("Testes no VS Code", ["out/test/runTest.js"], { env: { VSCODE_EXECUTABLE: executavel } });

    if (opt.ensaio) {
        console.log("\nEnsaio concluído: tudo passou e nada foi publicado.");
        return;
    }

    if (!retomar) {
        etapa("Versão");
        criar_versao(opt.nivel);
    }
    const nova = versao();
    const refazer = `A versão ${nova} já tem commit e tag; rode de novo para terminar.`;

    if (opt.com_token) {
        etapa("Marketplace");
        const { codigo } = await node([VSCE, "publish", "--skip-duplicate"], { env });
        if (codigo !== 0) throw new Error(`Marketplace: falhou (código ${codigo})\n${refazer}`);
    }

    etapa("GitHub");
    try {
        // os dois ou nenhum: a tag sozinha publicaria uma versão que não está no ramo
        git("push", "--atomic", "origin", RAMO, "v" + nova);
    } catch (e) {
        throw new Error(`O envio ao GitHub falhou. ${refazer}\n${e.message}`);
    }

    if (!opt.com_token) {
        etapa("Publicação pelo GitHub");
        await acompanhar("v" + nova);
    }
    terminou(nova);
}

main().catch((e) => {
    console.error("\nPAROU: " + e.message);
    process.exit(1);
});
