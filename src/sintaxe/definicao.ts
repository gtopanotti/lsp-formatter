import { analisar } from "./analisar";
import { Arvore } from "./arvore";
import { achar_nativa } from "./nativas";
import { Ocorrencia, Trecho, achar_ocorrencias, listar_ocorrencias } from "./ocorrencias";

export interface Destino {
    /* Na implementação de função, o comando inteiro; no resto, só o nome */
    trecho: Trecho;
    nome: Trecho;
}

export interface Definicao {
    /* O nome na posição consultada */
    origem: Trecho;
    /* Onde ele é declarado. Função: as implementações ou, sem nenhuma no fonte, os "Definir
     * Funcao". Pode ser mais de um: regra real chega a declarar a mesma variável duas vezes. */
    destinos: Destino[];
    /* O nome, em minúsculas, da função que não é nativa nem está implementada no fonte: o corpo pode estar em
     * outro arquivo. Só com ele "destinos" pode vir vazio. */
    sem_corpo?: string;
}

/* Definição da função, da variável, do cursor ou do rótulo cujo nome está no offset. Não há definição de função
 * nativa nem de variável sem declaração no fonte (do sistema, campo de tela). */
export function achar_definicao(arvore: Arvore, offset: number): Definicao | undefined {
    const achadas = achar_ocorrencias(arvore, offset);
    if (!achadas) return undefined;

    const declaradas = achadas.todas.filter((o) => o.papel !== "uso");
    const implementadas = declaradas.filter((o) => o.papel === "implementacao");
    const destinos = (implementadas.length ? implementadas : declaradas).map(para_destino);

    const { especie, valor } = achadas.origem;
    // * A declarada no fonte é do usuário, mesmo com nome de nativa
    const do_usuario = especie === "funcao" && (declaradas.length > 0 || !achar_nativa(valor));
    const sem_corpo = do_usuario && !implementadas.length ? valor : undefined;
    if (!destinos.length && sem_corpo === undefined) return undefined;
    return { origem: so_offsets(achadas.origem), destinos, sem_corpo };
}

/* Onde a função com esse nome (em minúsculas) está implementada no fonte */
export function achar_implementacoes(texto: string, nome: string): Destino[] {
    // * Numa pasta com centenas de arquivos, só os que têm o nome são lidos como código
    if (!texto.toLowerCase().includes(nome)) return [];
    return listar_ocorrencias(analisar(texto))
        .filter((o) => o.papel === "implementacao" && o.valor === nome)
        .map(para_destino);
}

function para_destino(o: Ocorrencia): Destino {
    return { trecho: so_offsets(o.comando ?? o), nome: so_offsets(o) };
}

function so_offsets({ inicio, fim }: Trecho): Trecho {
    return { inicio, fim };
}
