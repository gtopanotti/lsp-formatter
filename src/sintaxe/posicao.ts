import { Token } from "./tokens";

export interface Posicao {
    /* O token em que o cursor está ou em que ele encosta pelo fim; entre dois tokens, o seguinte */
    indice: number;
    lugar: "codigo" | "texto" | "comentario";
}

/* Onde o cursor está. Encostado do lado de fora de um texto ou de um comentário já fechado, é código. */
export function localizar(tokens: Token[], offset: number): Posicao {
    let indice = 0;
    for (let fim = tokens.length - 1; indice < fim; ) {
        const meio = (indice + fim) >> 1;
        if (tokens[meio].fim < offset) indice = meio + 1;
        else fim = meio;
    }

    const dentro = (e: { inicio: number; fim: number; aberto?: true }) =>
        e.inicio < offset && (offset < e.fim || (offset === e.fim && e.aberto === true));
    const tok = tokens[indice];
    if (tok.tipo === "texto" && dentro(tok)) return { indice, lugar: "texto" };
    if (tok.antes.some((e) => e.tipo !== "espaco" && dentro(e))) return { indice, lugar: "comentario" };
    return { indice, lugar: "codigo" };
}

/* Devolve a função que diz em que linha e coluna está um offset. Contam a partir de 0, com as quebras de linha do
 * VS Code. */
export function contador_de_linhas(texto: string): (offset: number) => { linha: number; coluna: number } {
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
        return { linha: de, coluna: offset - inicios[de] };
    };
}
