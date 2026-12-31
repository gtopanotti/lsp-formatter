import { Arvore, Conserto } from "./arvore";
import { NosDoFonte } from "./nos_do_fonte";
import { Ocorrencia, Trecho } from "./ocorrencias";
import { Usos } from "./usos";

/* As regras da linguagem que viram aviso, e se cada uma vem ligada. O nome é o da configuração
 * "lsp.avisos.<nome>" (package.json) e o código que aparece no painel Problemas.
 *
 * Vem ligada só a que quase nunca acusou à toa nas regras de produção: elas compilam e rodam, então
 * um aviso frequente lá é quase sempre falso. "node scripts/corpus.js" conta quantos cada uma dá. */
export const REGRAS = {
    comentarioSemFechar: true,
    linhaLonga: true,
    caractereInvalido: true,
    nomeParecido: true,
    definirFaltando: true,
    tipoErrado: true,
    cursorSemFechar: true,
    funcaoSemDefinir: true,
    funcaoSemCorpo: true,
    colunaForaDoSelect: true,
    variavelSemValor: false,
    textoSemDefinir: false,
    colunasDoCursor: false,
    sqlSenior2: false,
};

export type Regra = keyof typeof REGRAS;

/* A regra que não estiver aqui fica como em REGRAS */
export type RegrasLigadas = Partial<Record<Regra, boolean>>;

export interface Aviso extends Trecho {
    codigo: Regra;
    mensagem: string;
    /* Não é erro: o editor mostra como informação */
    sugestao?: true;
    /* A função (em minúsculas) que não está no arquivo. O aviso só vale se ela também não estiver nos outros da pasta e
     * das de cima, e quem os lê é quem chama. */
    funcao_de_fora?: string;
    conserto?: Conserto;
}

/* O fonte já lido, para cada regra não ter de ler de novo */
export interface Fonte {
    texto: string;
    arvore: Arvore;
    ocorrencias: Ocorrencia[];
    nos: NosDoFonte;
    usos: Usos;
}

/* "nCodEmp", "aMsg", "P_aTipDoc": o prefixo de tipo em minúscula é de variável da regra. As que o ERP
 * fornece começam em maiúscula (DatSis, FinNumTit, USU_TCab_USU_Num) ou com "vs" (vsCodEmp). */
export const VARIAVEL_DA_REGRA = /^(?:[CP]_)?(?!vs)[a-z]{1,2}[A-Z]/;

/* As que vêm do ERP mesmo com "Definir" no arquivo: do identificador (VSCodEmp), do layout (FinPeCodFor)
 * e campo de tela (E140NFV_CodEmp, USU_TCab_USU_Num) */
export const VARIAVEL_DO_ERP = /^(?:vs|fin|usu_|[a-z]\d{3}[a-z]{3}_)/i;
