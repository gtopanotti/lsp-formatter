import { Arvore, Assinatura, No, Variavel, e_no, percorrer } from "./arvore";
import { Token } from "./tokens";

export interface Trecho {
    inicio: number;
    fim: number;
}

/* Um lugar do fonte em que aparece o nome de uma função, de uma variável (de qualquer tipo, cursor
 * inclusive) ou de um rótulo. Os offsets são só os do nome. */
export interface Ocorrencia extends Trecho {
    especie: "funcao" | "variavel" | "rotulo";
    /* Em minúsculas: a LSP não diferencia */
    valor: string;
    /* "declaracao" é o "Definir", o "Definir Funcao" ou o "Rotulo:"; "implementacao", a "Funcao X" */
    papel: "uso" | "declaracao" | "parametro" | "implementacao";
    /* O comando inteiro, na implementação da função */
    comando?: Trecho;
    /* A função em que está; sem ela, o nível do arquivo */
    escopo?: No;
    /* Fora do uso, o nó que declara: a variável ou a assinatura da função */
    declarada?: Variavel | Assinatura;
    /* ":nome" dentro de um texto */
    no_texto?: true;
}

/* ":nCodEmp" num texto é a variável nCodEmp, e ":BLOB(aDados)", a aDados. Vale para qualquer texto,
 * porque o SQL também é montado aos pedaços em variável. Colado numa palavra não é variável:
 * "HH24:MI", "font-family:Arial". */
const VARIAVEL_NO_SQL = /(?<![\p{L}\p{N}_:]):(?:blob\s*\(\s*)?(?!blob\s*\()([\p{L}_][\p{L}\p{N}_]*)/giu;

/* A mesma variável ainda sendo digitada, no fim do trecho: ":", ":nCod" */
export const COMECO_DE_VARIAVEL_NO_SQL = /(?<![\p{L}\p{N}_:]):(?:blob\s*\(\s*)?(?:[\p{L}_][\p{L}\p{N}_]*)?$/iu;

/* Todas as ocorrências, na ordem do texto. Ficam de fora comentário, campo de tabela e o que vem
 * depois do ".": coluna de cursor, campo de lista e método. */
export function listar_ocorrencias(arvore: Arvore): Ocorrencia[] {
    const ocorrencias: Ocorrencia[] = [];
    const chamadas = new Set<No>();

    const entrar = (raiz: No, escopo?: No) => {
        const anotar = (
            especie: Ocorrencia["especie"],
            nome: Token | undefined,
            papel: Ocorrencia["papel"],
            declarada?: Ocorrencia["declarada"],
            comando?: Trecho
        ) => {
            if (!nome) return;
            const { valor, inicio, fim } = nome;
            ocorrencias.push({ especie, valor, papel, inicio, fim, comando, escopo, declarada });
        };

        percorrer(raiz, (e) => {
            if (e === raiz) return true;
            if (!e_no(e)) {
                if (e.tipo !== "texto") return false;
                for (const achado of e.texto.matchAll(VARIAVEL_NO_SQL)) {
                    const fim = e.inicio + achado.index! + achado[0].length;
                    const inicio = fim - achado[1].length;
                    const valor = achado[1].toLowerCase();
                    ocorrencias.push({ especie: "variavel", valor, papel: "uso", inicio, fim, escopo, no_texto: true });
                }
                return false;
            }
            switch (e.tipo) {
                case "funcao":
                    entrar(e, e);
                    return false;
                case "definir":
                    // * Os parâmetros do "Definir Funcao" só existem nele
                    if (!e.funcao) return true;
                    entrar(e, e);
                    return false;
                case "assinatura":
                    if (raiz.tipo === "funcao") anotar("funcao", e.nome, "implementacao", e, raiz);
                    else anotar("funcao", e.nome, "declaracao", e);
                    return true;
                case "parametros":
                    for (const v of e.variaveis) anotar("variavel", v.nome, "parametro", v);
                    return false;
                case "variavel":
                    anotar("variavel", e.nome, "declaracao", e);
                    return true;
                case "campos":
                    return false;
                case "chamada":
                    chamadas.add(e.funcao);
                    return true;
                case "nome":
                    // * Como argumento, um tipo também é nome: AdicionarCampo("CodCli", Numero)
                    if (e.token.tipo === "nome") anotar(chamadas.has(e) ? "funcao" : "variavel", e.token, "uso");
                    return false;
                case "rotulo":
                    anotar("rotulo", e.nome, "declaracao");
                    return false;
                case "vapara":
                    anotar("rotulo", e.rotulo, "uso");
                    return false;
            }
            return true;
        });
    };
    entrar(arvore.programa);
    return ocorrencias;
}

export interface OcorrenciasDoNome {
    /* A que está na posição consultada */
    origem: Ocorrencia;
    /* As da mesma função, variável ou rótulo, com a origem, na ordem do texto */
    todas: Ocorrencia[];
}

/* As ocorrências do nome que está no offset, seja na declaração, no uso ou no SQL */
export function achar_ocorrencias(arvore: Arvore, offset: number): OcorrenciasDoNome | undefined {
    const lidas = listar_ocorrencias(arvore);
    const origem = lidas.find((o) => o.inicio <= offset && offset <= o.fim);
    if (!origem) return undefined;

    const iguais = lidas.filter((o) => o.especie === origem.especie && o.valor === origem.valor);
    const declaradas = iguais.filter((o) => o.papel !== "uso");
    const dono = onde_foi_declarada(origem, declaradas);
    return { origem, todas: iguais.filter((o) => onde_foi_declarada(o, declaradas) === dono) };
}

/* A função em que está a declaração que vale para a ocorrência; undefined é o nível do arquivo.
 * Vale a da própria função e, sem ela, a do arquivo. Sem nenhuma das duas, a da função mais próxima
 * acima: o "Definir" de uma função vale para as seguintes, e regra real conta com isso até para
 * cursor. Parâmetro não sai da função. "declaradas" são as declarações do mesmo nome. */
export function onde_foi_declarada(
    o: Pick<Ocorrencia, "especie" | "escopo" | "inicio">,
    declaradas: Ocorrencia[]
): No | undefined {
    if (o.especie === "funcao") return undefined;
    if (declaradas.some((d) => d.escopo === o.escopo)) return o.escopo;
    if (declaradas.some((d) => !d.escopo)) return undefined;
    const de_outras = declaradas.filter((d) => d.papel === "declaracao");
    const acima = de_outras.filter((d) => d.inicio < o.inicio);
    return (acima[acima.length - 1] ?? de_outras[0])?.escopo;
}

/* Para cada ocorrência, a posição da primeira do mesmo nome: a mesma função, variável ou rótulo */
export function agrupar(ocorrencias: Ocorrencia[]): number[] {
    const por_nome = new Map<string, { declaradas: Ocorrencia[]; primeiras: Map<No | undefined, number> }>();
    const chave = (o: Ocorrencia) => o.especie + " " + o.valor;
    for (const o of ocorrencias) {
        let nome = por_nome.get(chave(o));
        if (!nome) por_nome.set(chave(o), (nome = { declaradas: [], primeiras: new Map() }));
        if (o.papel !== "uso") nome.declaradas.push(o);
    }
    return ocorrencias.map((o, i) => {
        const { declaradas, primeiras } = por_nome.get(chave(o))!;
        const dono = onde_foi_declarada(o, declaradas);
        if (!primeiras.has(dono)) primeiras.set(dono, i);
        return primeiras.get(dono)!;
    });
}
