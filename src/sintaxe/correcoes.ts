import { analisar } from "./analisar";
import { Arvore, Comando, No } from "./arvore";
import { colher_nos } from "./nos_do_fonte";
import { Ocorrencia, listar_ocorrencias } from "./ocorrencias";
import { Problema } from "./problemas";
import { classificar_usos } from "./usos";

/* Troca de texto[inicio..fim) por outro */
interface Troca {
    inicio: number;
    fim: number;
    texto: string;
}

/* Uma alteração que resolve um problema, para a lâmpada do editor */
export interface Correcao {
    titulo: string;
    trocas: Troca[];
    /* A escolha óbvia: o "Corrigir automaticamente" do VS Code aplica sem perguntar */
    preferida: boolean;
}

/* As correções de um problema do fonte. O fonte corrigido é lido de novo, e a correção só vale se o erro de
 * sintaxe sair sem dar lugar a outro ou, nos avisos, se não criar nenhum: pôr o ";" no meio de "Somar 1, 2);"
 * não resolve nada, e aí não há o que oferecer. */
export function listar_correcoes(texto: string, arvore: Arvore, problema: Problema, eol: string): Correcao[] {
    const limite = arvore.erros.length - (problema.codigo === "sintaxe" ? 1 : 0);
    return montar(texto, arvore, problema, eol).flatMap((opcoes) => {
        // * Fica a que deixa menos erros; empatadas, a primeira
        let melhor: { correcao: Correcao; erros: number } | undefined;
        for (const correcao of opcoes) {
            const erros = analisar(aplicar(texto, correcao.trocas)).erros.length;
            if (erros <= limite && (!melhor || erros < melhor.erros)) melhor = { correcao, erros };
        }
        return melhor ? [melhor.correcao] : [];
    });
}

export function aplicar(texto: string, trocas: Troca[]): string {
    let resultado = "";
    let pos = 0;
    for (const troca of trocas) {
        resultado += texto.slice(pos, troca.inicio) + troca.texto;
        pos = troca.fim;
    }
    return resultado + texto.slice(pos);
}

/* Cada item da lista é uma linha da lâmpada, com as formas de fazer aquilo: só uma delas é oferecida */
function montar(texto: string, arvore: Arvore, { inicio, fim, conserto }: Problema, eol: string): Correcao[][] {
    if (!conserto) return [];
    const por = (em: number, novo: string): Troca => ({ inicio: em, fim: em, texto: novo });
    switch (conserto.tipo) {
        case "por":
            return [
                conserto.textos.map((novo) => ({
                    titulo: `Acrescentar "${novo.trim()}"`,
                    trocas: [por(conserto.em, novo)],
                    preferida: true,
                })),
            ];
        case "por_barra": {
            const barra = (em: number) => por(em, /\s/.test(texto[em - 1]) ? "\\" : " \\");
            const { em, todas } = conserto;
            const so_esta = { titulo: 'Acrescentar "\\" no fim da linha', trocas: [barra(em)], preferida: todas.length === 1 };
            const em_todas = { titulo: `Acrescentar "\\" nas ${todas.length} linhas do texto`, trocas: todas.map(barra), preferida: true };
            return todas.length > 1 ? [[em_todas], [so_esta]] : [[so_esta]];
        }
        case "fechar_aspas": {
            // * O texto foi até o fim da linha e pode ter levado o resto do comando: 'Se (aX = "abc) { @ comentário @'.
            // * A primeira opção é a que deixa mais fora dele, porque depois do SQL do cursor o ";" pode faltar. Não é a
            // * preferida: a aspa pode ser do meio da linha ('"CodPro:  + aCod')
            const linha = texto.slice(texto.lastIndexOf("\n", conserto.em - 1) + 1, conserto.em);
            const opcoes: Correcao[] = [];
            for (const lido of [linha.replace(/@[^@]*@?\s*$/, ""), linha])
                for (let resto = /[\s;(){}]*$/.exec(lido)![0].length; resto >= 0; resto--) {
                    const em = conserto.em - linha.length + lido.length - resto;
                    opcoes.push({ titulo: "Fechar as aspas", trocas: [por(em, conserto.aspa)], preferida: false });
                }
            return [opcoes];
        }
        case "trocar":
            return [
                [
                    {
                        titulo: conserto.por
                            ? `Trocar "${texto.slice(inicio, fim)}" por "${conserto.por}"`
                            : "Tirar o caractere invisível",
                        trocas: [{ inicio, fim, texto: conserto.por }],
                        preferida: true,
                    },
                ],
            ];
        case "trocar_nome": {
            // * O nome errado não existe no fonte: onde mais ele aparecer, é o mesmo engano
            const lugares = achar_iguais(arvore, inicio);
            const onde = lugares.length > 1 ? ` nos ${lugares.length} lugares` : "";
            return [
                [
                    {
                        titulo: `Trocar "${texto.slice(inicio, fim)}" por "${conserto.por}"${onde}`,
                        trocas: lugares.map((o) => ({ inicio: o.inicio, fim: o.fim, texto: conserto.por })),
                        preferida: true,
                    },
                ],
            ];
        }
        case "definir": {
            const uso = listar_ocorrencias(arvore).find((o) => o.inicio === inicio);
            const troca = uso && por_definir(texto, comandos_do_escopo(arvore, uso.escopo), uso, conserto.comando, eol);
            return troca ? [[{ titulo: `Acrescentar "${conserto.comando}"`, trocas: [troca], preferida: false }]] : [];
        }
    }
}

/* O nome que está no offset, em todos os lugares do fonte. Fica de fora o ":nome" que pode não ser a variável. */
function achar_iguais(arvore: Arvore, offset: number): Ocorrencia[] {
    const ocorrencias = listar_ocorrencias(arvore);
    const usos = classificar_usos(colher_nos(arvore), ocorrencias);
    const este = ocorrencias.find((o) => o.inicio === offset);
    return ocorrencias.filter(
        (o) => o.especie === este?.especie && o.valor === este.valor && usos.get(o.inicio) !== "solta"
    );
}

function comandos_do_escopo({ programa }: Arvore, escopo: No | undefined): Comando[] {
    if (!escopo) return programa.comandos;
    return (escopo.tipo === "funcao" && escopo.corpo?.comandos) || [];
}

/* Um "Definir" novo, junto com os que abrem a função ou o arquivo. Sem nenhum, ou se eles estiverem depois do
 * uso, antes do primeiro comando. */
function por_definir(texto: string, comandos: Comando[], uso: Ocorrencia, novo: string, eol: string): Troca | undefined {
    if (!comandos.length) return undefined;
    const primeiro = comandos.findIndex((c) => c.tipo === "definir");
    let ultimo = primeiro;
    while (comandos[ultimo + 1]?.tipo === "definir") ultimo++;

    const vizinho = comandos[ultimo] && comandos[ultimo].fim <= uso.inicio ? comandos[ultimo] : comandos[0];
    const linha = texto.slice(texto.lastIndexOf("\n", vizinho.inicio - 1) + 1, vizinho.inicio);
    const recuo = /\S/.test(linha) ? "" : linha;
    if (vizinho !== comandos[ultimo]) return { inicio: vizinho.inicio, fim: vizinho.inicio, texto: novo + eol + recuo };

    // * O comentário no fim da linha do último "Definir" é dele
    const depois = texto.slice(vizinho.fim);
    const comentario = /^(?:[^\S\r\n]|@[^@\r\n]*@?|\/\*(?:(?!\*\/)[^\r\n])*\*\/)*(?=\r?\n|$)/.exec(depois);
    if (comentario) {
        const em = vizinho.fim + comentario[0].trimEnd().length;
        return { inicio: em, fim: em, texto: eol + recuo + novo };
    }
    const espaco = /^\s*/.exec(depois)![0].length;
    return { inicio: vizinho.fim, fim: vizinho.fim + espaco, texto: eol + recuo + novo + eol + recuo };
}
