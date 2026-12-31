import { analisar } from "./analisar";
import { e_no, percorrer } from "./arvore";
import { FuncaoConhecida, achar_funcao } from "./funcoes";
import { listar_ocorrencias } from "./ocorrencias";
import { contador_de_linhas } from "./posicao";
import { Token } from "./tokens";

/* O nome de uma "Funcao X(...); { ... }" e onde ele está. Linha e coluna contam a partir de 0, como no VS Code. */
export interface FuncaoImplementada {
    nome: string;
    linha: number;
    coluna: number;
}

/* As funções implementadas no fonte, na ordem do texto: as mesmas da estrutura do código */
export function listar_funcoes_implementadas(texto: string): FuncaoImplementada[] {
    // * A maioria dos arquivos não tem função, e isto é bem mais rápido que ler o código
    if (!/funcao/i.test(texto)) return [];

    const nomes: Token[] = [];
    percorrer(analisar(texto).programa, (e) => {
        if (e_no(e) && e.tipo === "funcao" && e.assinatura.nome) nomes.push(e.assinatura.nome);
    });
    const onde = contador_de_linhas(texto);
    return nomes.map((nome) => ({ nome: nome.texto, ...onde(nome.inicio) }));
}

/* As mesmas, com a assinatura e o comentário de cada uma */
export function descrever_funcoes_implementadas(texto: string): FuncaoConhecida[] {
    if (!/funcao/i.test(texto)) return [];
    const ocorrencias = listar_ocorrencias(analisar(texto)).filter((o) => o.especie === "funcao");
    const nomes = new Set(ocorrencias.filter((o) => o.papel === "implementacao").map((o) => o.valor));
    return [...nomes].flatMap((nome) => achar_funcao(texto, ocorrencias, nome) ?? []);
}

/* Das funções procuradas (em minúsculas), as que estão implementadas no fonte */
export function quais_estao_implementadas(texto: string, procuradas: ReadonlySet<string>): string[] {
    // * Numa pasta com centenas de arquivos, só os que têm algum dos nomes são lidos como código
    const minusculo = texto.toLowerCase();
    if (![...procuradas].some((nome) => minusculo.includes(nome))) return [];
    const aqui = new Set(listar_funcoes_implementadas(texto).map(({ nome }) => nome.toLowerCase()));
    return [...procuradas].filter((nome) => aqui.has(nome));
}

/* Se o nome serve para o que foi digitado no Ctrl+T, pela regra do VS Code: as letras aparecem na mesma ordem,
 * mesmo separadas e sem diferenciar maiúsculas. Ele filtra e ordena de novo o que recebe; o que ele ignora no texto
 * digitado tem de ser ignorado aqui também, ou a função não chegaria até ele. */
export function filtro_da_busca(digitado: string): (nome: string) => boolean {
    const letras = [...digitado.toLowerCase().replace(/[*…"#\s]/g, "")];
    return (nome) => {
        const minusculo = nome.toLowerCase();
        let pos = 0;
        return letras.every((letra) => (pos = minusculo.indexOf(letra, pos) + 1) > 0);
    };
}
