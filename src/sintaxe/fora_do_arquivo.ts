import { analisar } from "./analisar";
import { colher_nos } from "./nos_do_fonte";
import { listar_ocorrencias } from "./ocorrencias";
import { Alvo } from "./renomear";
import { Uso, classificar_usos } from "./usos";

export interface Vizinho {
    /* Como mostrar ao usuário */
    nome: string;
    texto: string;
}

/* O que dizer a quem renomeou só neste arquivo uma variável que outro também usa pelo nome, ou undefined se nada
 * indica isso: a que só é lida aqui, porque o valor vem de fora, e a que só recebe valor aqui, se outro arquivo a
 * lê sem dar valor a ela. O mesmo nome em dois arquivos, sozinho, não diz nada: nCodEmp está em quase todos. */
export function avisar_outros_arquivos(texto: string, alvo: Alvo, vizinhos: Vizinho[]): string | undefined {
    const { nome, especie, ocorrencias } = alvo;
    const valor = nome.toLowerCase();
    const inicio = `"${nome}" só mudou neste arquivo.`;
    if (especie !== "variavel" || ocorrencias.some((o) => o.papel === "parametro")) return undefined;

    const daqui = new Set(ocorrencias.map((o) => o.inicio));
    const { recebe, le, objeto } = resumir(ler_nome(texto, valor).filter((o) => daqui.has(o.inicio)));
    if (objeto || recebe === le) return undefined;
    const outros = vizinhos.filter((v) => {
        const la = resumir(ler_nome(v.texto, valor));
        return le ? la.recebe : la.le && !la.recebe;
    });
    const onde = listar(outros);
    if (le) {
        const de_onde = outros.length ? ` Nesta pasta, ela recebe valor em: ${onde}.` : "";
        return `${inicio} Ela não recebe valor aqui: se ele vem de fora, o nome tem de mudar lá também.${de_onde}`;
    }
    return outros.length ? `${inicio} Ela recebe valor aqui e, nesta pasta, é lida em: ${onde}.` : undefined;
}

/* O que dizer da função que tem corpo em mais de um arquivo da pasta e, por isso, só mudou num deles */
export function avisar_outros_corpos(nome: string, usam: { nome: string }[], outros_corpos: { nome: string }[]): string {
    return (
        `"${nome}" só mudou neste arquivo. Na mesma pasta, ela também tem corpo em: ${listar(outros_corpos)}. ` +
        `Não dá para saber qual vale para quem a usa: ${listar(usam)}.`
    );
}

function ler_nome(texto: string, valor: string) {
    // * Antes de ler o código, que é o que demora numa pasta com centenas de arquivos
    if (!texto.toLowerCase().includes(valor)) return [];
    const arvore = analisar(texto);
    const ocorrencias = listar_ocorrencias(arvore);
    const usos = classificar_usos(colher_nos(arvore), ocorrencias);
    return ocorrencias
        .filter((o) => o.especie === "variavel" && o.valor === valor)
        .map(({ inicio }) => ({ inicio, uso: usos.get(inicio) }));
}

function resumir(lidas: { uso?: Uso }[]) {
    const tem = (...usos: Uso[]) => lidas.some(({ uso }) => uso !== undefined && usos.includes(uso));
    return { recebe: tem("recebe", "talvez"), le: tem("le", "talvez", "solta"), objeto: tem("objeto") };
}

const MAXIMO_DE_NOMES = 3;

export function listar(arquivos: { nome: string }[]): string {
    const nomes = arquivos.slice(0, MAXIMO_DE_NOMES).map((v) => v.nome);
    const resto = arquivos.length - nomes.length;
    return nomes.join(", ") + (resto ? ` e mais ${resto}` : "");
}
