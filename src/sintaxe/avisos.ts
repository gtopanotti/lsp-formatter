import { Arvore, e_no, percorrer } from "./arvore";
import { avisar_nomes } from "./avisos_de_nomes";
import { avisar_sql } from "./avisos_de_sql";
import { avisar_tipos } from "./avisos_de_tipos";
import { colher_nos } from "./nos_do_fonte";
import { listar_ocorrencias } from "./ocorrencias";
import { Aviso, Fonte, REGRAS, Regra, RegrasLigadas } from "./regras";
import { classificar_usos } from "./usos";

const MAXIMO_DA_LINHA = 255;

/* O que não existe no Windows-1252. O "\ufffd" fica de fora: é o acento de um arquivo aberto na codificação errada, que
 * tem o seu próprio aviso. */
const FORA_DO_CP1252 =
    /[^\u0000-\u007f\u00a0-\u00ff\ufffd€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]+/gu;
/* O que se escreve no lugar */
const NO_LUGAR: { [caractere: string]: string | undefined } = {
    "→": "->", "←": "<-", "⇒": "=>", "≤": "<=", "≥": ">=", "≠": "<>", "−": "-", "‐": "-", "‑": "-", "′": "'", "″": '"',
};
/* Os que não aparecem na tela: vêm junto com o que se cola de uma página ou de um documento */
const INVISIVEIS = /^[\u0080-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]+$/;

/* Os avisos das regras ligadas, na ordem do texto */
export function listar_avisos(texto: string, arvore: Arvore, ligadas: RegrasLigadas = {}): Aviso[] {
    const ligada = (regra: Regra) => ligadas[regra] ?? REGRAS[regra];
    const avisos: Aviso[] = [];
    if (ligada("comentarioSemFechar")) avisos.push(...comentarios_sem_fechar(arvore));
    if (ligada("linhaLonga")) avisos.push(...linhas_longas(texto));
    if (ligada("caractereInvalido")) avisos.push(...caracteres_invalidos(texto, arvore));

    // * Com erro de sintaxe, um "Definir" ou um "FecharCursor()" pode estar no trecho que não deu para ler:
    // * o que depende do arquivo inteiro espera o código ficar certo de novo
    if (!arvore.erros.length) {
        const ocorrencias = listar_ocorrencias(arvore);
        const nos = colher_nos(arvore);
        const fonte: Fonte = { texto, arvore, ocorrencias, nos, usos: classificar_usos(nos, ocorrencias) };
        for (const avisar of [avisar_nomes, avisar_tipos, avisar_sql]) avisos.push(...avisar(fonte, ligada));
    }
    return avisos.sort((a, b) => a.inicio - b.inicio);
}

function comentarios_sem_fechar({ programa }: Arvore): Aviso[] {
    const avisos: Aviso[] = [];
    percorrer(programa, (e) => {
        if (e_no(e)) return;
        for (const { tipo, aberto, inicio, fim, texto } of e.antes)
            if (aberto && tipo === "comentario_arroba")
                avisos.push({
                    codigo: "comentarioSemFechar",
                    mensagem: 'Falta o "@" que fecha o comentário, nesta mesma linha',
                    inicio,
                    fim,
                    conserto: { tipo: "por", em: inicio + texto.trimEnd().length, textos: [" @"] },
                });
    });
    return avisos;
}

/* O ERP guarda as regras em Windows-1252 e troca por "?" o que não existe nele. Fora de texto e de comentário, o caractere
 * já é um erro de sintaxe: aí só vai o aviso que tem conserto, como o do espaço invisível, que o erro não explica. */
function caracteres_invalidos(texto: string, { erros }: Arvore): Aviso[] {
    const avisos: Aviso[] = [];
    for (const { 0: achado, index } of texto.matchAll(FORA_DO_CP1252)) {
        let inicio = index!;
        const fim = inicio + achado.length;
        // * "a" + "~" em dois caracteres, como alguns programas gravam o "ã"
        const composto = (texto[inicio - 1] + achado).normalize("NFC");
        let por: string | undefined;
        if (inicio && composto.length === 1 && composto.charCodeAt(0) < 0x100) {
            inicio--;
            por = composto;
        } else if (INVISIVEIS.test(achado)) por = "";
        else if ([...achado].every((c) => NO_LUGAR[c] !== undefined)) por = [...achado].map((c) => NO_LUGAR[c]).join("");

        if (por === undefined && erros.some((e) => e.inicio < fim && e.fim > inicio)) continue;

        const codigos = [...achado].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0"));
        const qual = por === "" ? `Caractere invisível (${codigos.join(" ")})` : `"${texto.slice(inicio, fim)}"`;
        avisos.push({
            codigo: "caractereInvalido",
            mensagem: `${qual} não existe no Windows-1252, a codificação das regras: no ERP vira "?"`,
            inicio,
            fim,
            conserto: por === undefined ? undefined : { tipo: "trocar", por },
        });
    }
    return avisos;
}

/* Sublinha só o que passa do limite */
function linhas_longas(texto: string): Aviso[] {
    const avisos: Aviso[] = [];
    for (let inicio = 0; inicio < texto.length; ) {
        const quebra = texto.indexOf("\n", inicio);
        let fim = quebra < 0 ? texto.length : quebra;
        const seguinte = fim + 1;
        if (texto[fim - 1] === "\r") fim--;
        if (fim - inicio > MAXIMO_DA_LINHA)
            avisos.push({
                codigo: "linhaLonga",
                mensagem: `Linha com ${fim - inicio} caracteres: quebre para ter no máximo ${MAXIMO_DA_LINHA}`,
                sugestao: true,
                inicio: inicio + MAXIMO_DA_LINHA,
                fim,
            });
        inicio = seguinte;
    }
    return avisos;
}
