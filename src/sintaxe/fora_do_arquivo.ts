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

/* O que dizer a quem renomeou só neste arquivo algo que outro também usa pelo nome, ou undefined se nada
 * indica isso. Função: a que outro arquivo da pasta chama ou declara sem ter o corpo. Variável: a que só é lida
 * aqui, porque o valor vem de fora, e a que só recebe valor aqui, se outro arquivo a lê sem dar valor a ela. O
 * mesmo nome em dois arquivos, sozinho, não diz nada: nCodEmp está em quase todos. */
export function avisar_outros_arquivos(texto: string, alvo: Alvo, vizinhos: Vizinho[]): string | undefined {
    const { nome, especie, ocorrencias } = alvo;
    const valor = nome.toLowerCase();
    const inicio = `"${nome}" só mudou neste arquivo.`;
    if (especie === "funcao") {
        const usam = vizinhos.filter((v) => {
            const papeis = ler_nome(v.texto, especie, valor).map((o) => o.papel);
            return papeis.length > 0 && !papeis.includes("implementacao");
        });
        return usam.length ? `${inicio} Nesta pasta, a função também é usada em: ${listar(usam)}.` : undefined;
    }
    if (especie !== "variavel" || ocorrencias.some((o) => o.papel === "parametro")) return undefined;

    const daqui = new Set(ocorrencias.map((o) => o.inicio));
    const { recebe, le, objeto } = resumir(ler_nome(texto, especie, valor).filter((o) => daqui.has(o.inicio)));
    if (objeto || recebe === le) return undefined;
    const outros = vizinhos.filter((v) => {
        const la = resumir(ler_nome(v.texto, especie, valor));
        return le ? la.recebe : la.le && !la.recebe;
    });
    const onde = listar(outros);
    if (le) {
        const de_onde = outros.length ? ` Nesta pasta, ela recebe valor em: ${onde}.` : "";
        return `${inicio} Ela não recebe valor aqui: se ele vem de fora, o nome tem de mudar lá também.${de_onde}`;
    }
    return outros.length ? `${inicio} Ela recebe valor aqui e, nesta pasta, é lida em: ${onde}.` : undefined;
}

function ler_nome(texto: string, especie: Alvo["especie"], valor: string) {
    // * Antes de ler o código, que é o que demora numa pasta com centenas de arquivos
    if (!texto.toLowerCase().includes(valor)) return [];
    const arvore = analisar(texto);
    const ocorrencias = listar_ocorrencias(arvore);
    const usos = classificar_usos(colher_nos(arvore), ocorrencias);
    return ocorrencias
        .filter((o) => o.especie === especie && o.valor === valor)
        .map(({ papel, inicio }) => ({ papel, inicio, uso: usos.get(inicio) }));
}

function resumir(lidas: { uso?: Uso }[]) {
    const tem = (...usos: Uso[]) => lidas.some(({ uso }) => uso !== undefined && usos.includes(uso));
    return { recebe: tem("recebe", "talvez"), le: tem("le", "talvez", "solta"), objeto: tem("objeto") };
}

const MAXIMO_DE_NOMES = 3;

function listar(vizinhos: Vizinho[]): string {
    const nomes = vizinhos.slice(0, MAXIMO_DE_NOMES).map((v) => v.nome);
    const resto = vizinhos.length - nomes.length;
    return nomes.join(", ") + (resto ? ` e mais ${resto}` : "");
}
