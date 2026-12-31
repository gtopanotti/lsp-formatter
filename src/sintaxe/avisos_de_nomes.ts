import { Conserto } from "./arvore";
import { achar_nativa, e_nativa_do_hcm, listar_nativas } from "./nativas";
import { nome_da_funcao } from "./nos_do_fonte";
import { Ocorrencia, Trecho } from "./ocorrencias";
import { Aviso, Fonte, Regra, VARIAVEL_DA_REGRA, VARIAVEL_DO_ERP } from "./regras";
import { tipo_do_simbolo } from "./simbolos";

/* O que só um cursor tem. "Proximo()" fica de fora: lista também tem. */
const SO_DE_CURSOR = new Set(["sql", "abrircursor", "fecharcursor", "achou", "naoachou"]);

/* O tipo que o prefixo do nome diz: "nQtdPed" é Numero */
const TIPO_DO_PREFIXO: { [prefixo: string]: string | undefined } = { a: "Alfa", n: "Numero", d: "Data" };

/* O que se sabe de uma variável no arquivo inteiro, em qualquer função */
interface Variavel {
    declaradas: Ocorrencia[];
    /* Onde recebe valor, ou talvez receba, pela primeira vez */
    recebe?: Ocorrencia;
    /* Onde é lida pela primeira vez; "objeto" é a leitura do que vem antes do "." */
    lida?: Ocorrencia;
    objeto?: Ocorrencia;
    /* A primeira leitura em que o valor não pode ter vindo de outro arquivo */
    lida_sem_valor?: Ocorrencia;
}

/* nomeParecido, definirFaltando, variavelSemValor, funcaoSemDefinir e funcaoSemCorpo. No máximo um aviso por nome, no
 * primeiro lugar em que ele aparece: a causa é a mesma nos outros. */
export function avisar_nomes(fonte: Fonte, ligada: (regra: Regra) => boolean): Aviso[] {
    return [...avisar_variaveis(fonte, ligada), ...avisar_funcoes(fonte, ligada)];
}

function avisar_variaveis({ texto, ocorrencias, nos, usos }: Fonte, ligada: (regra: Regra) => boolean): Aviso[] {
    const variaveis = new Map<string, Variavel>();
    const vem_de_fora = valores_de_fora(ocorrencias);
    for (const o of ocorrencias) {
        if (o.especie !== "variavel") continue;
        let v = variaveis.get(o.valor);
        if (!v) variaveis.set(o.valor, (v = { declaradas: [] }));
        const uso = usos.get(o.inicio);
        if (!uso) v.declaradas.push(o);
        else if (uso === "recebe" || uso === "talvez") v.recebe ??= o;
        else if (uso === "le") {
            v.lida ??= o;
            if (!v.lida_sem_valor && !vem_de_fora(o)) v.lida_sem_valor = o;
        }
        else if (uso === "objeto") v.objeto ??= o;
    }
    const cursores = new Set<string>();
    for (const { objeto, nome } of nos.membros)
        if (objeto.tipo === "nome" && nome && SO_DE_CURSOR.has(nome.valor)) cursores.add(objeto.token.valor);

    const escrito = ({ inicio, fim }: Trecho) => texto.slice(inicio, fim);
    const avisos: Aviso[] = [];
    const avisar = (codigo: Regra, { inicio, fim }: Trecho, mensagem: string, conserto?: Conserto) =>
        avisos.push({ codigo, mensagem, inicio, fim, conserto });

    for (const [valor, v] of variaveis) {
        const { declaradas, recebe, lida, objeto, lida_sem_valor } = v;
        if (declaradas.length) {
            const depois = ligada("definirFaltando") && definir_depois_do_uso(v);
            if (depois)
                avisar(
                    "definirFaltando",
                    depois.uso,
                    `"${escrito(depois.uso)}" é usada aqui e só tem "Definir" na linha ${linha(texto, depois.definir)}: ` +
                        "o Definir tem de vir antes"
                );
            continue;
        }

        if (objeto) {
            const certo =
                ligada("nomeParecido") &&
                achar_parecido(valor, variaveis, (outra) => e_objeto(outra));
            if (certo)
                avisar("nomeParecido", objeto, `"${escrito(objeto)}" não tem Definir. Seria "${escrito(certo)}"?`, {
                    tipo: "trocar_nome",
                    por: escrito(certo),
                });
            else if (ligada("definirFaltando") && cursores.has(valor)) {
                const comando = `Definir Cursor ${escrito(objeto)};`;
                avisar("definirFaltando", objeto, `Falta "${comando}" antes deste ponto`, { tipo: "definir", comando });
            }
            continue;
        }
        if (recebe || !lida) continue;
        const certo =
            ligada("nomeParecido") &&
            achar_parecido(valor, variaveis, (_, semelhanca) => semelhanca === "certa");
        if (certo)
            avisar("nomeParecido", lida, `"${escrito(lida)}" não recebe valor neste arquivo. Seria "${escrito(certo)}"?`, {
                tipo: "trocar_nome",
                por: escrito(certo),
            });
        else if (lida_sem_valor && ligada("variavelSemValor") && VARIAVEL_DA_REGRA.test(escrito(lida_sem_valor))) {
            const nome = escrito(lida_sem_valor);
            const tipo = /^[a-z][A-Z]/.test(nome) ? TIPO_DO_PREFIXO[nome[0]] : undefined;
            avisar(
                "variavelSemValor",
                lida_sem_valor,
                `"${nome}" não recebe valor nem tem Definir neste arquivo: confira o nome ou declare`,
                tipo ? { tipo: "definir", comando: `Definir ${tipo} ${nome};` } : undefined
            );
        }
    }
    return avisos;
}

/* Diz se a variável lida num lugar pode ter recebido valor em outro arquivo, porque sem "Definir" ela vale
 * em todos: numa função implementada lá e chamada aqui, ou em quem chama a função em que ela é lida, quando
 * ninguém a chama aqui. */
function valores_de_fora(ocorrencias: Ocorrencia[]): (lida: Ocorrencia) => boolean {
    const chamadas = new Set<string>();
    const implementadas = new Set<string>();
    for (const { especie, papel, valor } of ocorrencias) {
        if (especie !== "funcao") continue;
        if (papel === "uso") chamadas.add(valor);
        else if (papel === "implementacao") implementadas.add(valor);
    }
    const chama_de_fora = [...chamadas].some((nome) => !implementadas.has(nome) && !achar_nativa(nome));
    return ({ escopo }) =>
        chama_de_fora || (escopo?.tipo === "funcao" && !chamadas.has(escopo.assinatura.nome?.valor ?? ""));
}

/* O uso que vem antes de qualquer "Definir" e de qualquer atribuição, havendo um "Definir" depois */
function definir_depois_do_uso({ declaradas, recebe, lida, objeto }: Variavel) {
    const uso = lida && objeto ? (lida.inicio < objeto.inicio ? lida : objeto) : lida ?? objeto;
    if (!uso || (recebe && recebe.inicio < uso.inicio) || VARIAVEL_DO_ERP.test(uso.valor)) return undefined;
    if (declaradas.some((d) => d.inicio < uso.inicio)) return undefined;
    const definir = declaradas.find((d) => d.papel === "declaracao");
    return definir && { uso, definir };
}

/* Cursor, lista, tabela ou serviço: não existe sem "Definir" */
function e_objeto({ declaradas }: Variavel): boolean {
    return declaradas.some(
        ({ declarada }) =>
            declarada?.tipo === "variavel" && ["cursor", "lista", "servico"].includes(tipo_do_simbolo(declarada))
    );
}

/* Uma variável que tem Definir ou recebe valor e cujo nome é quase o mesmo. Devolve onde ela aparece. */
function achar_parecido(
    valor: string,
    variaveis: Map<string, Variavel>,
    serve: (outra: Variavel, semelhanca: Semelhanca) => boolean
): Ocorrencia | undefined {
    for (const [nome, outra] of variaveis) {
        const onde = outra.declaradas[0] ?? outra.recebe;
        if (!onde) continue;
        const semelhanca = comparar_nomes(valor, nome);
        if (semelhanca && serve(outra, semelhanca)) return onde;
    }
    return undefined;
}

function avisar_funcoes({ texto, ocorrencias, nos }: Fonte, ligada: (regra: Regra) => boolean): Aviso[] {
    const funcoes = ocorrencias.filter((o) => o.especie === "funcao");
    const conhecidas = new Map<string, string>();
    for (const o of funcoes) if (o.papel !== "uso") conhecidas.set(o.valor, texto.slice(o.inicio, o.fim));

    // * Sem saber os parâmetros, não dá para escrever o "Definir Funcao" de quem os recebe
    const com_parametros = new Set(nos.chamadas.filter((c) => c.argumentos.length).map(nome_da_funcao));

    const avisos: Aviso[] = ligada("funcaoSemCorpo") ? funcoes_sem_corpo(texto, funcoes) : [];
    if (!ligada("nomeParecido") && !ligada("funcaoSemDefinir")) return avisos;
    const vistas = new Set<string>();
    for (const { valor, papel, inicio, fim } of funcoes) {
        if (papel !== "uso" || vistas.has(valor) || conhecidas.has(valor)) continue;
        if (achar_nativa(valor) || e_nativa_do_hcm(valor)) continue;
        vistas.add(valor);
        const nome = texto.slice(inicio, fim);
        const certo =
            ligada("nomeParecido") &&
            [...conhecidas.values(), ...listar_nativas().map((n) => n.nome)].find((outro) =>
                comparar_nomes(valor, outro.toLowerCase())
            );
        if (certo)
            avisos.push({
                codigo: "nomeParecido",
                mensagem: `A função "${nome}" não está neste arquivo nem é nativa. Seria "${certo}"?`,
                funcao_de_fora: valor,
                conserto: { tipo: "trocar_nome", por: certo },
                inicio,
                fim,
            });
        else if (ligada("funcaoSemDefinir"))
            avisos.push({
                codigo: "funcaoSemDefinir",
                mensagem:
                    `A função "${nome}" não é nativa nem está neste arquivo ou nos outros da pasta: confira o nome ou, ` +
                    `se ela estiver em outro lugar, declare com "Definir Funcao ${nome}();"`,
                funcao_de_fora: valor,
                conserto: com_parametros.has(valor) ? undefined : { tipo: "definir", comando: `Definir Funcao ${nome}();` },
                inicio,
                fim,
            });
    }
    return avisos;
}

/* As chamadas que só têm o "Definir Funcao". O corpo pode estar em outro arquivo, e quem o procura é quem chama. A que
 * ninguém chama aqui é só uma declaração que sobrou: regra em produção tem dessas, e funciona. */
function funcoes_sem_corpo(texto: string, funcoes: Ocorrencia[]): Aviso[] {
    const chamadas = new Set(funcoes.filter((o) => o.papel === "uso").map((o) => o.valor));
    const vistas = new Set(funcoes.filter((o) => o.papel === "implementacao").map((o) => o.valor));
    const avisos: Aviso[] = [];
    for (const { valor, papel, inicio, fim } of funcoes) {
        if (papel !== "declaracao" || !chamadas.has(valor) || vistas.has(valor)) continue;
        if (achar_nativa(valor) || e_nativa_do_hcm(valor)) continue;
        vistas.add(valor);
        avisos.push({
            codigo: "funcaoSemCorpo",
            mensagem:
                `A função "${texto.slice(inicio, fim)}" é chamada aqui, mas só tem o "Definir Funcao": o corpo dela não ` +
                "está neste arquivo, nos outros da pasta nem nas pastas acima",
            funcao_de_fora: valor,
            inicio,
            fim,
        });
    }
    return avisos;
}

/* "certa": sobra ou falta uma letra, ou duas estão invertidas (nCodMep). "duvidosa": uma letra é outra, o que
 * nas abreviações do ERP costuma dar um nome que também existe (nCodFor e nCodPor). */
type Semelhanca = "certa" | "duvidosa";

/* Se dois nomes, em minúsculas, estão a um erro de digitação um do outro. Não conta diferença em número
 * (nVlr1 e nVlr2) nem no prefixo de tipo (nCodEmp e aCodEmp; DatSis e dDatSis). */
export function comparar_nomes(a: string, b: string): Semelhanca | undefined {
    if (a.length < 5 || a === b || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return undefined;
    if (a.slice(1) === b || a === b.slice(1)) return undefined;
    let i = 0;
    while (a[i] === b[i]) i++;
    let j = 0;
    while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    const em_a = a.slice(i, a.length - j);
    const em_b = b.slice(i, b.length - j);
    if (/\d/.test(em_a + em_b)) return undefined;
    if (em_a.length + em_b.length === 1) return "certa";
    if (em_a.length === 2 && em_a === em_b[1] + em_b[0]) return "certa";
    return em_a.length === 1 && em_b.length === 1 ? "duvidosa" : undefined;
}

function linha(texto: string, { inicio }: Trecho): number {
    return texto.slice(0, inicio).split("\n").length;
}
