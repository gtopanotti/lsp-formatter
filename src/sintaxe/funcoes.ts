import { No, Variavel, e_no } from "./arvore";
import { Parametro, achar_nativa } from "./nativas";
import { Ocorrencia } from "./ocorrencias";
import { tipo_legivel } from "./simbolos";
import { Token } from "./tokens";

/* Função do próprio arquivo, de outro arquivo ou nativa, com o que há para mostrar dela */
export interface FuncaoConhecida {
    nome: string;
    nativa: boolean;
    /* Sem eles, a assinatura da nativa não é conhecida */
    parametros?: Parametro[];
    /* Na nativa, a página da documentação */
    url?: string;
    /* Na do arquivo, os comentários logo acima dela */
    contrato?: string;
    /* Na de outro arquivo, o caminho dele a partir da pasta do documento */
    arquivo?: string;
}

/* A função com esse nome (em minúsculas), dadas as ocorrências do fonte. A do arquivo vale mais que a
 * nativa e, nela, a implementação vale mais que o "Definir Funcao". */
export function achar_funcao(texto: string, ocorrencias: Ocorrencia[], nome: string): FuncaoConhecida | undefined {
    const declaradas = ocorrencias.filter((o) => o.especie === "funcao" && o.valor === nome && o.papel !== "uso");
    const escolhida = declaradas.find((o) => o.papel === "implementacao") ?? declaradas[0];
    if (escolhida?.declarada?.tipo !== "assinatura") {
        const nativa = achar_nativa(nome);
        return nativa && { ...nativa, nativa: true };
    }

    const variaveis = escolhida.declarada.parametros?.variaveis ?? [];
    let contrato: string | undefined;
    for (const o of [escolhida, ...declaradas]) contrato ??= o.escopo && comentario_acima(texto, o.escopo);
    return {
        nome: texto.slice(escolhida.inicio, escolhida.fim),
        nativa: false,
        parametros: variaveis.map(ler_parametro),
        contrato,
    };
}

export function ler_parametro(variavel: Variavel): Parametro {
    return {
        nome: variavel.nome?.texto ?? "",
        tipo: tipo_legivel(variavel),
        direcao: variavel.end ? "saida" : "entrada",
    };
}

export interface AssinaturaEscrita {
    texto: string;
    /* Onde cada parâmetro está no texto */
    parametros: { inicio: number; fim: number }[];
}

/* "IntParaAlfa(Numero Num_Origem, Alfa End Alfa_Destino)". Sem os parâmetros, só o nome. */
export function escrever_assinatura({ nome, parametros }: Pick<FuncaoConhecida, "nome" | "parametros">): AssinaturaEscrita {
    if (!parametros) return { texto: nome, parametros: [] };
    let texto = nome + "(";
    const lugares = parametros.map((p, i) => {
        if (i) texto += ", ";
        const inicio = texto.length;
        texto += escrever_parametro(p);
        return { inicio, fim: texto.length };
    });
    return { texto: texto + ")", parametros: lugares };
}

export function escrever_parametro({ nome, tipo, direcao }: Parametro): string {
    return [tipo, direcao === "saida" && "End", nome].filter(Boolean).join(" ");
}

/* Os comentários que terminam na linha de cima do comando (ou na mesma), sem linha em branco no meio.
 * O que está no fim da linha do comando anterior é dele, e não deste. */
function comentario_acima(texto: string, comando: No): string | undefined {
    const { antes } = primeiro_token(comando);
    const quebras = (i: number) => (antes[i].tipo === "espaco" ? antes[i].texto.split("\n").length - 1 : 0);

    let primeiro = antes.length;
    while (primeiro > 0 && quebras(primeiro - 1) < 2) primeiro--;
    // * Chegou ao comando anterior sem linha em branco: pula o resto da linha dele
    if (primeiro === 0 && antes.length && antes[0].inicio > 0)
        while (primeiro < antes.length && !quebras(primeiro)) primeiro++;

    const comentarios = antes.slice(primeiro).filter((e) => e.tipo !== "espaco");
    if (!comentarios.length) return undefined;
    const { inicio } = comentarios[0];
    const recuo = inicio - (texto.lastIndexOf("\n", inicio) + 1);
    return texto
        .slice(inicio, comentarios[comentarios.length - 1].fim)
        .split(/\r?\n/)
        .map((linha, i) => (i ? linha.replace(new RegExp(`^[ \\t]{0,${recuo}}`), "") : linha).trimEnd())
        .join("\n");
}

function primeiro_token(no: No): Token {
    const [primeiro] = no.filhos;
    return e_no(primeiro) ? primeiro_token(primeiro) : primeiro;
}
