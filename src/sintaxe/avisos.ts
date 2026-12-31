import { Arvore, e_no, percorrer } from "./arvore";
import { avisar_nomes } from "./avisos_de_nomes";
import { avisar_sql } from "./avisos_de_sql";
import { avisar_tipos } from "./avisos_de_tipos";
import { colher_nos } from "./nos_do_fonte";
import { listar_ocorrencias } from "./ocorrencias";
import { Aviso, Fonte, REGRAS, Regra, RegrasLigadas } from "./regras";
import { classificar_usos } from "./usos";

const MAXIMO_DA_LINHA = 255;

/* Os avisos das regras ligadas, na ordem do texto */
export function listar_avisos(texto: string, arvore: Arvore, ligadas: RegrasLigadas = {}): Aviso[] {
    const ligada = (regra: Regra) => ligadas[regra] ?? REGRAS[regra];
    const avisos: Aviso[] = [];
    if (ligada("comentarioSemFechar")) avisos.push(...comentarios_sem_fechar(arvore));
    if (ligada("linhaLonga")) avisos.push(...linhas_longas(texto));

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
