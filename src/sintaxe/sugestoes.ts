import { analisar } from "./analisar";
import { Arvore, No, e_no, percorrer } from "./arvore";
import { achar_chamada } from "./chamada";
import { FuncaoConhecida, achar_funcao, escrever_assinatura, ler_parametro } from "./funcoes";
import { MembroDoObjeto, Objeto, ler_objeto, listar_membros } from "./membros";
import { Nativa, achar_nativa, listar_nativas } from "./nativas";
import { COMECO_DE_VARIAVEL_NO_SQL, Ocorrencia, listar_ocorrencias, onde_foi_declarada } from "./ocorrencias";
import { localizar } from "./posicao";
import { TipoSimbolo, dimensoes_legiveis, tipo_do_simbolo } from "./simbolos";
import { SNIPPETS, Snippet } from "./snippets";
import { RESERVADAS, TIPOS_DE_VARIAVEL, Token, ler_tokens, reservada_legivel } from "./tokens";

export interface Sugestao {
    /* "palavra" é qualquer outra do texto, que o VS Code sugeriria se não houvesse nenhuma sugestão nossa */
    tipo: TipoSimbolo | MembroDoObjeto["tipo"] | "reservada" | "palavra";
    nome: string;
    /* Tipo da variável, assinatura da função ou o que se sabe do membro */
    detalhe: string;
    /* A função de outro arquivo */
    de_fora?: FuncaoConhecida;
}

export interface Sugestoes {
    itens: Sugestao[];
    /* À parte, porque são sempre as mesmas: quem mostra pode guardar os itens prontos */
    nativas: Nativa[];
    /* Só os que cabem ali: nenhum no meio de um comando */
    snippets: Snippet[];
    /* Pedir de novo na próxima letra: a palavra pode virar uma reservada, e aí não há sugestão */
    incompletas: boolean;
}

/* O que cabe na posição do cursor */
type Contexto =
    | { tipo: "nada" }
    | { tipo: "codigo"; cabem: ComandosQueCabem }
    | { tipo: "variavel_no_sql" }
    | { tipo: "rotulo" }
    /* Depois de "objeto.". "numa_expressao": o valor dele vai ser lido, como em "nX = Cur_X." */
    | { tipo: "membro"; objeto: Objeto; numa_expressao: boolean };

/* Quantos comandos cabem no lugar da palavra que está sendo digitada: "um" é o corpo de um "Se" sem chaves */
type ComandosQueCabem = "nenhum" | "um" | "varios";

/* As sugestões para o cursor, ou undefined se ali não cabe nenhuma: o VS Code mostra então as palavras do
 * texto, como sem a extensão. "palavras_de_fora" são as dos outros documentos abertos, e "funcoes_de_fora", as que
 * estão implementadas nas pastas próximas. */
export function listar_sugestoes(
    texto: string,
    offset: number,
    palavras_de_fora: Iterable<string> = [],
    funcoes_de_fora: FuncaoConhecida[] = []
): Sugestoes | undefined {
    const tokens = ler_tokens(texto);
    const contexto = ler_contexto(texto, tokens, offset);
    if (contexto.tipo === "nada") return undefined;

    const prefixo = /[\p{L}\p{N}_]*$/u.exec(texto.slice(Math.max(0, offset - 100), offset))![0].toLowerCase();
    const arvore = analisar(texto);
    if (contexto.tipo === "membro") {
        const itens = ordenar_membros(listar_membros(texto, arvore, contexto.objeto, offset), contexto.numa_expressao);
        return itens.length ? { itens, nativas: [], snippets: [], incompletas: false } : undefined;
    }

    // * O nome que está sendo digitado não é uma ocorrência: é o que se quer completar
    const ocorrencias = listar_ocorrencias(arvore).filter((o) => o.fim < offset || o.inicio >= offset);

    if (contexto.tipo === "rotulo") {
        const rotulos = ocorrencias.filter((o) => o.especie === "rotulo" && o.papel === "declaracao");
        const itens = rotulos.map((o) => sugestao("rotulo", texto.slice(o.inicio, o.fim)));
        return { itens: sem_repetir(itens), nativas: [], snippets: [], incompletas: false };
    }

    const variaveis = listar_variaveis(texto, arvore, ocorrencias, offset);
    if (contexto.tipo === "variavel_no_sql") {
        const itens = variaveis.visiveis.filter((v) => v.tipo === "variavel" || v.tipo === "constante");
        return { itens, nativas: [], snippets: [], incompletas: false };
    }

    const snippets = snippets_que_cabem(contexto.cabem, () => funcao_do_cursor(arvore, offset) !== undefined);
    // * Palavra já inteira: com uma sugestão na tela, o Enter depois do "Inicio" não quebraria a linha. Nenhum comando
    // * começa com "Cursor": quem escreve isso ali quer o snippet.
    if (RESERVADAS.has(prefixo)) {
        const com_o_nome = TIPOS_DE_VARIAVEL.has(prefixo) ? snippets.filter((s) => s.nome.toLowerCase() === prefixo) : [];
        return com_o_nome.length ? { itens: [], nativas: [], snippets: com_o_nome, incompletas: true } : undefined;
    }
    const reservadas = [...RESERVADAS];
    const itens = sem_repetir([
        ...variaveis.visiveis,
        ...listar_funcoes(texto, ocorrencias),
        // * Com o mesmo nome, a nativa vale mais, como no F12
        ...funcoes_de_fora
            .filter(({ nome }) => !achar_nativa(nome))
            .map((f) => ({ ...sugestao("funcao", f.nome, escrever_assinatura(f).texto), de_fora: f })),
        ...reservadas.filter((r) => r.length > 2).map((r) => sugestao("reservada", reservada_legivel(r))),
    ]);
    const usadas = new Set(itens.map((s) => s.nome.toLowerCase()));
    const nativas = listar_nativas().filter((n) => !usadas.has(n.nome.toLowerCase()));
    for (const n of nativas) usadas.add(n.nome.toLowerCase());
    for (const nome of [...reservadas, ...variaveis.escondidas]) usadas.add(nome);
    const palavras = [...listar_palavras(texto, offset), ...palavras_de_fora].filter((p) => !usadas.has(p.toLowerCase()));
    return {
        itens: [...itens, ...sem_repetir(palavras.map((p) => sugestao("palavra", p)))],
        nativas,
        snippets,
        incompletas: reservadas.some((r) => r.startsWith(prefixo)),
    };
}

function sugestao(tipo: Sugestao["tipo"], nome: string, detalhe = ""): Sugestao {
    return { tipo, nome, detalhe };
}

/* Numa expressão, primeiro o que tem valor para ler (as colunas e o "Achou"); no começo do comando, os métodos */
function ordenar_membros(membros: MembroDoObjeto[], numa_expressao: boolean): Sugestao[] {
    const ordem = numa_expressao ? ["campo", "propriedade", "metodo"] : ["metodo", "propriedade", "campo"];
    return ordem.flatMap((tipo) =>
        membros.filter((m) => m.tipo === tipo).map(({ tipo, nome, detalhe }) => sugestao(tipo, nome, detalhe))
    );
}

/* Sem diferenciar maiúsculas, fica a primeira */
function sem_repetir(sugestoes: Sugestao[]): Sugestao[] {
    const por_nome = new Map<string, Sugestao>();
    for (const s of sugestoes) if (!por_nome.has(s.nome.toLowerCase())) por_nome.set(s.nome.toLowerCase(), s);
    return [...por_nome.values()];
}

/* As palavras do texto, inclusive as de comentário e SQL, uma vez cada. Fica de fora a que o cursor toca. */
export function listar_palavras(texto: string, offset = -1): Set<string> {
    const palavras = new Set<string>();
    for (const { 0: palavra, index } of texto.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu))
        if (index! >= offset || index! + palavra.length < offset) palavras.add(palavra);
    return palavras;
}

function ler_contexto(texto: string, tokens: Token[], offset: number): Contexto {
    const { indice, lugar } = localizar(tokens, offset);
    if (lugar === "comentario") return { tipo: "nada" };
    if (lugar === "texto") {
        const { inicio } = tokens[indice];
        return { tipo: COMECO_DE_VARIAVEL_NO_SQL.test(texto.slice(inicio, offset)) ? "variavel_no_sql" : "nada" };
    }

    // * O que vem antes da palavra que está sendo digitada
    const tok = tokens[indice];
    const digitando = tok.inicio < offset && (tok.tipo === "nome" || tok.tipo === "reservada");
    if (tok.inicio < offset && tok.tipo === "numero") return { tipo: "nada" };
    const i = digitando || tok.inicio >= offset ? indice - 1 : indice;
    const anterior: Token | undefined = tokens[i];
    const mesma_linha = anterior && !texto.slice(anterior.fim, offset).includes("\n");
    // * O nome fica na linha do ".": na de baixo já é outro comando, e o de cima ficou pela metade
    if (mesma_linha && anterior.valor === ".") {
        const objeto = ler_objeto(tokens, i);
        return objeto ? { tipo: "membro", objeto, numa_expressao: e_expressao(tokens, objeto.raiz) } : { tipo: "nada" };
    }
    // * Acabou de digitar um rótulo: "FimRegra:"
    if (anterior?.valor === ":" && anterior.fim === offset) return { tipo: "nada" };

    if (mesma_linha && e_nome_novo(tokens, i)) return { tipo: "nada" };
    if (mesma_linha && anterior.valor === "vapara") return { tipo: "rotulo" };
    if (achar_chamada(tokens, offset)?.declaracao) return { tipo: "nada" };
    return { tipo: "codigo", cabem: acaba_a_linha(texto, tokens, offset) ? comandos_que_cabem(tokens, i, offset) : "nenhum" };
}

/* Depois do cursor não há mais nada na linha, a não ser um comentário ou o fim do bloco. Com o resto de um comando ali,
 * o snippet ficaria colado nele. */
function acaba_a_linha(texto: string, tokens: Token[], offset: number): boolean {
    const seguinte = tokens.find((t) => t.fim > offset || t.tipo === "fim_texto")!;
    if (seguinte.tipo === "fim_texto" || texto.slice(offset, seguinte.inicio).includes("\n")) return true;
    return seguinte.inicio >= offset && (seguinte.valor === "}" || seguinte.valor === "fim");
}

/* Pelo que vem antes: "i" é o último token antes da palavra. Entre o corpo do "Se" e o "Senao" não cabe nenhum:
 * o "Senao" ficaria sem o "Se" dele. */
function comandos_que_cabem(tokens: Token[], i: number, offset: number): ComandosQueCabem {
    const cabem = comandos_depois_de(tokens, i);
    const seguinte = tokens.find((t) => t.inicio >= offset);
    return cabem === "varios" && seguinte?.valor === "senao" ? "nenhum" : cabem;
}

function comandos_depois_de(tokens: Token[], i: number): ComandosQueCabem {
    const anterior: Token | undefined = tokens[i];
    if (!anterior || ["{", "}", "inicio", "fim", ":"].includes(anterior.valor)) return "varios";
    if (anterior.valor === "senao") return "um";
    if (anterior.valor === ";") return e_do_para(tokens, i) ? "nenhum" : "varios";
    // * O ")" de "Se (nX = 1)", e não o de uma chamada
    const cabecalho = anterior.valor === ")" ? tokens[abre_parentese(tokens, i - 1) - 1]?.valor : undefined;
    return cabecalho === "se" || cabecalho === "enquanto" || cabecalho === "para" ? "um" : "nenhum";
}

/* O ";" separa as partes de um "Para (nX = 1; nX < 5; nX++)" */
function e_do_para(tokens: Token[], i: number): boolean {
    return tokens[abre_parentese(tokens, i) - 1]?.valor === "para";
}

/* O "(" que está aberto no token "i", dentro do mesmo bloco, ou -1 */
function abre_parentese(tokens: Token[], i: number): number {
    for (let fechados = 0; i >= 0; i--) {
        const { valor } = tokens[i];
        if (["{", "}", "inicio", "fim"].includes(valor)) return -1;
        if (valor === ")") fechados++;
        if (valor !== "(") continue;
        if (!fechados) return i;
        fechados--;
    }
    return -1;
}

function snippets_que_cabem(cabem: ComandosQueCabem, dentro_de_funcao: () => boolean): Snippet[] {
    if (cabem === "nenhum") return [];
    if (cabem === "um") return SNIPPETS.filter((s) => s.onde === "comando");
    const de_arquivo = !dentro_de_funcao();
    return SNIPPETS.filter((s) => s.onde !== "arquivo" || de_arquivo);
}

/* O nome não começa um comando: vem depois de "=", de outro operador, de "(" ou de "," */
function e_expressao(tokens: Token[], nome: Token): boolean {
    const anterior: Token | undefined = tokens[tokens.indexOf(nome) - 1];
    if (!anterior) return false;
    return anterior.tipo === "operador" || ["(", "[", ",", "e", "ou"].includes(anterior.valor);
}

/* Depois do token vem um nome que está sendo criado, ou o tipo dele: "Definir |", "Definir Alfa |",
 * "Alfa End |", "Funcao |" */
function e_nome_novo(tokens: Token[], i: number): boolean {
    const { tipo, valor } = tokens[i];
    if (tipo === "reservada") return valor === "definir" || valor === "funcao" || TIPOS_DE_VARIAVEL.has(valor);
    // * Dois nomes seguidos: o primeiro é um tipo ("interno.com.senior.X ws|"), menos em "Cur_X.SQL aSql"
    return tipo === "nome" && !(valor === "sql" && tokens[i - 1]?.valor === ".");
}

/* A função em que o cursor está. A que não tem o "}" vai até o próximo comando. */
function funcao_do_cursor(arvore: Arvore, offset: number): No | undefined {
    let achada: No | undefined;
    let sem_fim: No | undefined;
    percorrer(arvore.programa, (e) => {
        if (sem_fim && e.inicio >= sem_fim.fim) {
            if (offset <= e.inicio) achada = sem_fim;
            sem_fim = undefined;
        }
        if (!e_no(e) || e.inicio >= offset) return false;
        if (e.tipo === "funcao") {
            if (offset < e.fim) achada = e;
            else if (e.corpo && !e.corpo.fecha) sem_fim = e;
            return false;
        }
        return true;
    });
    return achada;
}

/* As variáveis que valem na posição, pela mesma regra do F12: as declaradas, com o tipo, e as que o fonte
 * usa sem "Definir" (do sistema, campo de tela). "escondidas" são as que só existem em outra função. */
function listar_variaveis(texto: string, arvore: Arvore, ocorrencias: Ocorrencia[], offset: number) {
    const por_nome = new Map<string, Ocorrencia[]>();
    for (const o of ocorrencias) {
        if (o.especie !== "variavel") continue;
        const iguais = por_nome.get(o.valor);
        if (iguais) iguais.push(o);
        else por_nome.set(o.valor, [o]);
    }

    const aqui = { especie: "variavel" as const, escopo: funcao_do_cursor(arvore, offset), inicio: offset };
    const visiveis: Sugestao[] = [];
    const escondidas: string[] = [];
    for (const [valor, iguais] of por_nome) {
        const declaradas = iguais.filter((o) => o.papel !== "uso");
        const dono = onde_foi_declarada(aqui, declaradas);
        const { declarada } = declaradas.find((d) => d.escopo === dono) ?? {};
        if (declarada?.tipo === "variavel") {
            const { nome, tipo, direcao } = ler_parametro(declarada);
            const detalhe = tipo + dimensoes_legiveis(texto, declarada) + (direcao === "saida" ? " End" : "");
            visiveis.push(sugestao(tipo_do_simbolo(declarada), nome, detalhe));
            continue;
        }
        // * Fora da função que a declara, o mesmo nome é outra variável
        const sem_definir = iguais.find(
            (o) => o.papel === "uso" && (!declaradas.length || onde_foi_declarada(o, declaradas) === undefined)
        );
        if (sem_definir)
            visiveis.push(sugestao("variavel", texto.slice(sem_definir.inicio, sem_definir.fim), "sem Definir neste arquivo"));
        else escondidas.push(valor);
    }
    return { visiveis, escondidas };
}

/* As funções do arquivo, implementadas ou só com o "Definir Funcao" */
function listar_funcoes(texto: string, ocorrencias: Ocorrencia[]): Sugestao[] {
    const declaradas = ocorrencias.filter((o) => o.especie === "funcao" && o.papel !== "uso");
    return [...new Set(declaradas.map((o) => o.valor))].flatMap((nome) => {
        const funcao = achar_funcao(texto, declaradas, nome);
        return funcao ? [sugestao("funcao", funcao.nome, escrever_assinatura(funcao).texto)] : [];
    });
}
