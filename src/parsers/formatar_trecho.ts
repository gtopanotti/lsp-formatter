import { analisar } from "../sintaxe/analisar";
import { aplicar } from "../sintaxe/correcoes";
import { Trecho } from "../sintaxe/ocorrencias";
import { TrechoDoFonte, ampliar_selecao, comandos_que_cabem, linhas_da_selecao } from "../sintaxe/trecho";
import { Formatado, Formatador, formatar } from "./formatar";
import { Edicao, gerar_edicoes } from "./gerar_edicoes";

/* O que impede de formatar está no código, e não no formatador. "onde" é o lugar do erro de sintaxe ou o começo do
 * comando que não cabe nas linhas pedidas. */
export class CodigoRecusado extends Error {
    constructor(mensagem: string, readonly onde: number) {
        super(mensagem);
    }
}

export interface OpcoesDoTrecho {
    formatador: Formatador;
    eol: "\n" | "\r\n";
    tamanho_tab: number;
    /* A configuração "lsp.formatarSql" */
    formatar_sql?: boolean;
    /* Só muda as linhas da seleção e as que completam os comandos delas. Se o trecho inteiro mudaria outras,
     * formata os comandos que cabem inteiros, e recusa se não há nenhum. */
    so_as_linhas?: boolean;
}

export interface TrechoFormatado {
    edicoes: Edicao[];
    /* O documento inteiro depois das edições */
    texto: string;
    /* Por que uma parte da seleção ficou como estava, se ficou */
    recusa?: Error;
}

/* Formata os comandos que a seleção toca, e nada fora das linhas deles. O trecho passa sozinho pelo formatador, com a
 * mesma conferência do documento inteiro, então o resto do arquivo pode ter código que o formatador não lê. Lança
 * CodigoRecusado ou o erro do formatador, que termina em "(linha:coluna)" do documento, e aí nada pode ser aplicado. */
export function formatar_trecho(original: string, selecao: Trecho, opcoes: OpcoesDoTrecho): TrechoFormatado {
    const arvore = analisar(original);
    const tudo = selecao.inicio <= 0 && selecao.fim >= original.length;
    const trecho: TrechoDoFonte | undefined = tudo
        ? { inicio: 0, fim: original.length, margem: "", erro: arvore.erros[0] }
        : ampliar_selecao(original, arvore, selecao, opcoes.tamanho_tab);
    if (!trecho) return { edicoes: [], texto: original };

    if (!opcoes.so_as_linhas) return formatado(original, formatar_linhas(original, trecho, opcoes));

    const linhas = linhas_da_selecao(original, arvore, selecao);
    let recusa: Error;
    try {
        const edicoes = formatar_linhas(original, trecho, opcoes);
        if (!edicoes.some((e) => muda_fora(original, e, linhas))) return formatado(original, edicoes);
        const [de, ate] = [trecho.inicio, trecho.fim].map((offset) => linha_de(original, offset));
        recusa = new CodigoRecusado(
            `o comando vai da linha ${de} à ${ate}. Para formatar, selecione ele todo`,
            trecho.inicio
        );
    } catch (erro) {
        // * Com o erro nas próprias linhas, não se sabe o que é comando inteiro
        if (trecho.erro && trecho.erro.inicio <= linhas.fim && trecho.erro.fim >= linhas.inicio) throw erro;
        recusa = erro;
    }

    const edicoes: Edicao[] = [];
    let formatou = false;
    for (const parte of comandos_que_cabem(original, arvore, linhas, opcoes.tamanho_tab)) {
        try {
            edicoes.push(...formatar_linhas(original, parte, opcoes));
            formatou = true;
        } catch {
            // * O motivo que se mostra é o do trecho inteiro
        }
    }
    if (!formatou) throw recusa;
    return { ...formatado(original, edicoes), recusa };
}

function formatado(original: string, edicoes: Edicao[]): TrechoFormatado {
    return { edicoes, texto: aplicar(original, edicoes) };
}

/* As edições do trecho, com a posição no documento */
function formatar_linhas(original: string, trecho: TrechoDoFonte, opcoes: OpcoesDoTrecho): Edicao[] {
    const { inicio, fim, margem, erro } = trecho;
    if (erro) throw new CodigoRecusado(`${erro.mensagem} (linha ${linha_de(original, erro.inicio)})`, erro.inicio);

    const parte = original.slice(inicio, fim);
    const { texto, casados } = formatar_parte(parte, linha_de(original, inicio), margem, opcoes);
    return gerar_edicoes(parte, texto, casados).map((e) => ({
        inicio: e.inicio + inicio,
        fim: e.fim + inicio,
        texto: e.texto,
    }));
}

function linha_de(texto: string, offset: number): number {
    return texto.slice(0, offset).split("\n").length;
}

function formatar_parte(
    parte: string,
    primeira_linha: number,
    margem: string,
    { formatador, eol, tamanho_tab, formatar_sql }: OpcoesDoTrecho
): Formatado {
    try {
        return formatar(formatador, parte, eol, tamanho_tab, { margem, formatar_sql });
    } catch (erro) {
        const mensagem = String(erro?.message ?? erro);
        throw new Error(mensagem.replace(/\((\d+):(\d+)\)$/, (_, l, c) => `(${+l + primeira_linha - 1}:${c})`));
    }
}

/* Uma edição vai de um caractere não branco ao outro: o que muda de fato pode ser só um pedaço dela */
function muda_fora(original: string, { inicio, fim, texto }: Edicao, linhas: Trecho): boolean {
    let de = 0;
    let ate = texto.length;
    for (; fim > inicio && ate > de && original[fim - 1] === texto[ate - 1]; fim--) ate--;
    for (; fim > inicio && ate > de && original[inicio] === texto[de]; inicio++) de++;
    return inicio < linhas.inicio || fim > linhas.fim;
}
