import { Arvore, Comando, Definir, Elemento, e_no, percorrer } from "./arvore";
import { Espaco, Token } from "./tokens";

/* Um trecho que dá para dobrar. As linhas contam a partir de 0: a "inicio" continua visível, e as
 * seguintes, até a "fim", somem. */
export interface Dobra {
    tipo: "bloco" | "definir" | "comando" | "comentario";
    inicio: number;
    fim: number;
}

/* O que dá para dobrar, na ordem do texto: no máximo uma dobra por linha, que é o que o VS Code
 * aceita, e sempre uma dentro da outra ou separadas, sem se cruzar.
 *
 * - A dobra do bloco começa na linha do cabeçalho ("Se (...)", "Funcao X();"), mesmo com o "{" ou o
 *   "Inicio" embaixo dele, e a linha do "}" ou do "Fim" fica visível: é nela que costuma estar o
 *   "Senao", que não pode sumir junto com o "Se".
 * - As outras somem até o fim, a não ser que a última linha tenha mais código. */
export function listar_dobras(texto: string, arvore: Arvore): Dobra[] {
    const linha = contador_de_linhas(texto);
    const dobras: Dobra[] = [];

    const anotar = (tipo: Dobra["tipo"], inicio: number, fim: number) => {
        if (fim > inicio) dobras.push({ tipo, inicio, fim });
    };
    const ate_o_fim = (tipo: Dobra["tipo"], inicio: number, fim: number) =>
        anotar(tipo, linha(inicio), linha(fim) - (tem_codigo_depois(texto, fim) ? 1 : 0));

    /* "antes" é o que vem antes do bloco no mesmo comando; um bloco solto não tem */
    const bloco = (e: { inicio: number; fim: number; fecha?: Token }, antes?: Elemento) => {
        const inicio = antes ? antes.fim : e.inicio;
        if (e.fecha) anotar("bloco", linha(inicio), linha(e.fecha.inicio) - 1);
        else ate_o_fim("bloco", inicio, e.fim);
    };

    const comentarios = (espacos: Espaco[], linha_anterior: number, linha_seguinte: number) => {
        let pilha: { inicio: number; fim: number } | undefined;
        const fechar_pilha = () => {
            if (pilha) ate_o_fim("comentario", pilha.inicio, pilha.fim);
            pilha = undefined;
        };
        // * A última linha com código ou com um comentário que veio da linha de cima
        let ocupada = linha_anterior;
        for (const e of espacos) {
            if (e.tipo === "espaco") continue;
            const primeira = linha(e.inicio);
            if (linha(e.fim) > primeira) {
                fechar_pilha();
                // * Sem o "*/", o comentário leva junto as linhas em branco do fim do arquivo
                ate_o_fim("comentario", e.inicio, e.inicio + e.texto.trimEnd().length);
                ocupada = linha(e.fim);
            } else if (primeira > ocupada && primeira < linha_seguinte) {
                if (pilha && primeira > linha(pilha.fim) + 1) fechar_pilha();
                pilha = { inicio: pilha ? pilha.inicio : e.inicio, fim: e.fim };
            }
        }
        fechar_pilha();
    };

    let linha_anterior = -1;
    percorrer(arvore.programa, (e) => {
        if (!e_no(e)) {
            comentarios(e.antes, linha_anterior, e.tipo === "fim_texto" ? Infinity : linha(e.inicio));
            linha_anterior = linha(e.fim);
            return;
        }
        switch (e.tipo) {
            case "programa":
            case "bloco":
                for (const grupo of grupos_de_definir(e.comandos))
                    ate_o_fim("definir", grupo[0].inicio, grupo[grupo.length - 1].fim);
                for (const c of e.comandos) if (c.tipo === "bloco") bloco(c);
                break;
            case "se":
            case "senao":
            case "enquanto":
            case "para":
            case "funcao":
                if (e.corpo?.tipo === "bloco") bloco(e.corpo, e.filhos[e.filhos.indexOf(e.corpo) - 1]);
                break;
            case "variavel":
                if (e.campos) bloco(e.campos, e.filhos[e.filhos.indexOf(e.campos) - 1]);
                break;
            case "cursor_sql":
            case "execsql":
            case "atribuicao":
            case "comando_expressao":
                ate_o_fim("comando", e.inicio, e.fim);
                break;
        }
    });

    // * Na mesma linha, fica a maior, que é a de fora
    dobras.sort((a, b) => a.inicio - b.inicio || b.fim - a.fim);
    return dobras.filter((d, i) => !i || d.inicio !== dobras[i - 1].inicio);
}

/* "Definir" seguidos, mesmo com linha em branco ou comentário entre eles. Um sozinho também conta,
 * para o "Definir Funcao" com os parâmetros em várias linhas; a tabela com campos já tem a dobra dela. */
function grupos_de_definir(comandos: Comando[]): Definir[][] {
    const grupos: Definir[][] = [];
    let grupo: Definir[] | undefined;
    for (const c of comandos) {
        if (c.tipo !== "definir") grupo = undefined;
        else if (grupo) grupo.push(c);
        else grupos.push((grupo = [c]));
    }
    return grupos.filter((g) => g.length > 1 || !g[0].variavel?.campos);
}

/* Se sobra algo na linha depois do offset, fora comentário que termina nela mesma */
function tem_codigo_depois(texto: string, offset: number): boolean {
    const fim_da_linha = /$/gm;
    fim_da_linha.lastIndex = offset;
    const resto = texto.slice(offset, fim_da_linha.exec(texto)?.index);
    return resto.replace(/@[^@]*@?|\/\*.*?\*\//g, "").trim() !== "";
}

/* Devolve a função que diz em que linha está um offset, com as quebras de linha do VS Code */
function contador_de_linhas(texto: string): (offset: number) => number {
    const inicios = [0];
    for (const quebra of texto.matchAll(/\r\n|\r|\n/g)) inicios.push(quebra.index! + quebra[0].length);
    return (offset) => {
        let de = 0;
        let ate = inicios.length - 1;
        while (de < ate) {
            const meio = (de + ate + 1) >> 1;
            if (inicios[meio] <= offset) de = meio;
            else ate = meio - 1;
        }
        return de;
    };
}
