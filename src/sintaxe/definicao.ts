import { Arvore } from "./arvore";
import { Trecho, achar_ocorrencias } from "./ocorrencias";

export interface Definicao {
    /* O nome na posição consultada */
    origem: Trecho;
    /* Onde ele é declarado. Função: as implementações ou, sem nenhuma no fonte, os "Definir
     * Funcao". Pode ser mais de um: regra real chega a declarar a mesma variável duas vezes. */
    destinos: { trecho: Trecho; nome: Trecho }[];
}

/* Definição da função, da variável, do cursor ou do rótulo cujo nome está no offset. Sem declaração
 * no fonte (função nativa, variável do sistema), não há definição. */
export function achar_definicao(arvore: Arvore, offset: number): Definicao | undefined {
    const achadas = achar_ocorrencias(arvore, offset);
    if (!achadas) return undefined;

    const declaradas = achadas.todas.filter((o) => o.papel !== "uso");
    const implementadas = declaradas.filter((o) => o.papel === "implementacao");
    const destinos = implementadas.length ? implementadas : declaradas;
    if (!destinos.length) return undefined;

    const so_offsets = ({ inicio, fim }: Trecho): Trecho => ({ inicio, fim });
    return {
        origem: so_offsets(achadas.origem),
        destinos: destinos.map((o) => ({ trecho: so_offsets(o.comando ?? o), nome: so_offsets(o) })),
    };
}
