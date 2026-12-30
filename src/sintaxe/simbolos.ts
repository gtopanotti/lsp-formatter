import { Arvore, CursorSql, Definir, Funcao, No, Rotulo, Variavel, e_no, percorrer } from "./arvore";
import { tabelas_do_from } from "./tabelas_do_from";
import { Token, conteudo_do_texto, reservada_legivel } from "./tokens";

/* O que aparece na estrutura do código. "variavel" é alfa, numero ou data; "constante", a mesma
 * coisa com o prefixo "C_"; "servico", todo tipo com ponto ("interno.com.senior..."). */
export type TipoSimbolo =
    | "funcao"
    | "variavel"
    | "constante"
    | "cursor"
    | "lista"
    | "servico"
    | "rotulo";

export interface Simbolo {
    tipo: TipoSimbolo;
    nome: string;
    /* Parâmetros da função, tipo da variável ou tabelas do cursor */
    detalhe: string;
    /* Offsets do comando inteiro */
    inicio: number;
    fim: number;
    /* Offsets só do nome */
    inicio_nome: number;
    fim_nome: number;
    /* O que foi declarado dentro da função */
    filhos: Simbolo[];
}

/* Os símbolos do nível do arquivo ou de uma função */
interface Escopo {
    simbolos: Simbolo[];
    de_fora?: Escopo;
}

/* Funções, variáveis, cursores e rótulos, na ordem do texto. "Definir Funcao" fica de fora: é só a
 * declaração, e o que interessa é onde a função está implementada. */
export function listar_simbolos(texto: string, arvore: Arvore): Simbolo[] {
    const arquivo: Escopo = { simbolos: [] };
    const sqls: { escopo: Escopo; comando: CursorSql }[] = [];

    const entrar = (raiz: No, escopo: Escopo) =>
        percorrer(raiz, (e) => {
            if (!e_no(e)) return false;
            if (e === raiz) return true;
            switch (e.tipo) {
                case "funcao": {
                    const simbolo = simbolo_da_funcao(texto, e);
                    if (simbolo) escopo.simbolos.push(simbolo);
                    if (e.corpo) entrar(e.corpo, { simbolos: simbolo?.filhos ?? [], de_fora: escopo });
                    return false;
                }
                case "definir": {
                    const simbolo = simbolo_da_variavel(texto, e);
                    if (simbolo) escopo.simbolos.push(simbolo);
                    return false;
                }
                case "rotulo":
                    escopo.simbolos.push(simbolo_do_rotulo(e));
                    return false;
                case "cursor_sql":
                    sqls.push({ escopo, comando: e });
                    return false;
            }
            return true;
        });
    entrar(arvore.programa, arquivo);

    detalhar_cursores(sqls);
    return arquivo.simbolos;
}

function criar(tipo: TipoSimbolo, nome: Token, detalhe: string, comando: No): Simbolo {
    return {
        tipo,
        nome: nome.texto,
        detalhe,
        inicio: comando.inicio,
        fim: comando.fim,
        inicio_nome: nome.inicio,
        fim_nome: nome.fim,
        filhos: [],
    };
}

function simbolo_da_funcao(texto: string, funcao: Funcao): Simbolo | undefined {
    const { nome, parametros } = funcao.assinatura;
    return nome && criar("funcao", nome, parametros ? numa_linha(texto, parametros) : "", funcao);
}

function simbolo_do_rotulo(rotulo: Rotulo): Simbolo {
    return criar("rotulo", rotulo.nome, "", rotulo);
}

function simbolo_da_variavel(texto: string, definir: Definir): Simbolo | undefined {
    const variavel = definir.variavel;
    if (!variavel?.nome) return undefined;
    const detalhe = tipo_legivel(variavel) + dimensoes_legiveis(texto, variavel);
    return criar(tipo_do_simbolo(variavel), variavel.nome, detalhe, definir);
}

export function tipo_do_simbolo({ nome, tipo_variavel, tokens_tipo }: Variavel): TipoSimbolo {
    if (tokens_tipo[0].tipo === "nome") return "servico";
    if (tipo_variavel === "cursor") return "cursor";
    if (["lista", "tabela", "grid"].includes(tipo_variavel)) return "lista";
    return nome?.valor.startsWith("c_") ? "constante" : "variavel";
}

/* "Alfa", "Numero" ou, no serviço, o tipo como está no fonte */
export function tipo_legivel({ tokens_tipo }: Variavel): string {
    if (tokens_tipo[0].tipo === "nome") return tokens_tipo.map((t) => t.texto).join("");
    return reservada_legivel(tokens_tipo[0].valor);
}

/* "[10]" ou, sem dimensão, "" */
export function dimensoes_legiveis(texto: string, { dimensoes }: Variavel): string {
    return dimensoes.map((d) => numa_linha(texto, d)).join("");
}

/* O trecho do fonte com os espaços normalizados: "(Numero pVal, Alfa End aRet)" */
function numa_linha(texto: string, no: No): string {
    return texto
        .slice(no.inicio, no.fim)
        .replace(/\s+/g, " ")
        .replace(/^([([])\s/, "$1")
        .replace(/\s([)\]])$/, "$1");
}

/* Troca o detalhe do cursor pelas tabelas que ele lê, tiradas dos .SQL com texto literal. O cursor
 * pode ser declarado no arquivo e receber o SQL dentro de uma função, e mais de um SQL. */
function detalhar_cursores(sqls: { escopo: Escopo; comando: CursorSql }[]) {
    const tabelas = new Map<Simbolo, string[]>();
    for (const { escopo, comando } of sqls) {
        const { objeto } = comando.alvo;
        if (objeto.tipo !== "nome") continue;

        const textos: string[] = [];
        percorrer(comando.sql, (e) => {
            if (!e_no(e) && e.tipo === "texto") textos.push(conteudo_do_texto(e));
        });
        const lidas = tabelas_do_from(textos.join(" "));
        for (const cursor of achar_cursor(escopo, objeto.token.valor))
            tabelas.set(cursor, [...(tabelas.get(cursor) ?? []), ...lidas]);
    }
    for (const [cursor, lidas] of tabelas) {
        const sem_repetir = new Map<string, string>();
        for (const t of lidas) if (!sem_repetir.has(t.toLowerCase())) sem_repetir.set(t.toLowerCase(), t);
        if (lidas.length) cursor.detalhe = [...sem_repetir.values()].join(", ");
    }
}

/* As declarações do cursor no escopo ou, sem nenhuma, no de fora. Regra real chega a declarar o
 * mesmo cursor duas vezes no mesmo lugar. */
function achar_cursor(escopo: Escopo | undefined, nome: string): Simbolo[] {
    for (; escopo; escopo = escopo.de_fora) {
        const iguais = escopo.simbolos.filter((s) => s.tipo === "cursor" && s.nome.toLowerCase() === nome);
        if (iguais.length) return iguais;
    }
    return [];
}
