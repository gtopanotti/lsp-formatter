import * as fs from "fs";
import * as path from "path";

export interface Parametro {
    nome: string;
    tipo?: string;
    /* "saida" é o "End". Sem direção, a documentação não diz qual das duas é. */
    direcao?: "entrada" | "saida";
}

export interface Nativa {
    nome: string;
    /* Na ordem da chamada. Sem eles, a função existe, mas a assinatura não é conhecida. */
    parametros?: Parametro[];
    /* Página da documentação da Senior */
    url?: string;
}

/* Gerado por scripts/nativas.js. Os parâmetros ficam como na LSP, "Alfa vOrigem, Numero End vRet",
 * com "?" no lugar do "End" quando não se sabe a direção. */
interface Arquivo {
    base: string;
    funcoes: { nome: string; parametros?: string; url?: string }[];
}

const ARQUIVO = path.join(__dirname, "..", "..", "dados", "nativas.json");

let nativas: Map<string, Nativa> | undefined;

/* Lido só no primeiro uso, para não atrasar a ativação da extensão */
function carregar(): Map<string, Nativa> {
    if (!nativas) {
        const { base, funcoes }: Arquivo = JSON.parse(fs.readFileSync(ARQUIVO, "utf8"));
        nativas = new Map(
            funcoes.map(({ nome, parametros, url }) => [
                nome.toLowerCase(),
                {
                    nome,
                    parametros: parametros?.split(", ").filter(Boolean).map(ler_parametro),
                    url: url && base + url,
                },
            ])
        );
    }
    return nativas;
}

function ler_parametro(texto: string): Parametro {
    const palavras = texto.split(" ");
    const nome = palavras.pop() as string;
    const marca = ["End", "?"].includes(palavras[palavras.length - 1]) ? palavras.pop() : undefined;
    const direcao = marca === "End" ? "saida" : marca ? undefined : "entrada";
    return { nome, tipo: palavras[0], direcao };
}

/* A função nativa com esse nome, sem diferenciar maiúsculas, ou undefined se não houver */
export function achar_nativa(nome: string): Nativa | undefined {
    return carregar().get(nome.toLowerCase());
}

export function listar_nativas(): Nativa[] {
    return [...carregar().values()];
}
