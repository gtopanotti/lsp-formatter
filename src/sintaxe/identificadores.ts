import * as fs from "fs";
import * as path from "path";

/* Identificador de regra: o ponto do ERP em que a regra é chamada */
export interface Identificador {
    codigo: string;
    /* O nome do módulo, "Vendas" */
    modulo: string;
    telas: string[];
    /* A ficha na documentação da Senior */
    url?: string;
}

/* Gerado por scripts/identificadores.js. O módulo são as três primeiras letras do código. */
interface Arquivo {
    base: string;
    modulos: Record<string, string>;
    identificadores: { codigo: string; telas?: string[]; pagina?: string }[];
}

const ARQUIVO = path.join(__dirname, "..", "..", "dados", "identificadores.json");

/* "VEN-140CNFEC01", com qualquer separador depois do módulo ou nenhum. O módulo pode faltar a partir do segundo
 * código do nome: "VEN-140CNFEC01-140CNFEC02". */
const CODIGO = /(?<![\p{L}\p{N}])(?:([A-Z]{3})[\s_-]*)?([A-Z0-9]{7,11})(?![\p{L}\p{N}])/giu;

/* Quantas telas aparecem no título: há identificador com mais de 60 */
const TELAS_NO_TITULO = 3;

let identificadores: Map<string, Identificador> | undefined;

/* Lido só quando aparece o primeiro nome de arquivo com algo parecido com um código, para não atrasar a ativação */
function carregar(): Map<string, Identificador> {
    if (!identificadores) {
        const { base, modulos, identificadores: lidos }: Arquivo = JSON.parse(fs.readFileSync(ARQUIVO, "utf8"));
        identificadores = new Map(
            lidos.map(({ codigo, telas = [], pagina }) => [
                codigo,
                { codigo, modulo: modulos[codigo.slice(0, 3)], telas, url: pagina && base + pagina },
            ])
        );
    }
    return identificadores;
}

/* Os identificadores que estão no nome do arquivo, na ordem. O que só parece um código, por não estar no catálogo,
 * fica de fora: no lugar dele não há nada certo a dizer. */
export function achar_identificadores(nome_do_arquivo: string): Identificador[] {
    const achados = new Set<Identificador>();
    let anterior: string | undefined;
    for (const [, escrito, codigo] of nome_do_arquivo.matchAll(CODIGO)) {
        const modulo = escrito ?? anterior;
        const achado = modulo && carregar().get(`${modulo}-${codigo}`.toUpperCase());
        if (!achado) continue;
        anterior = modulo;
        achados.add(achado);
    }
    return [...achados];
}

export function escrever_titulo({ codigo, modulo, telas }: Identificador): string {
    if (!telas.length) return `${codigo} · ${modulo}`;
    const sobram = telas.length - TELAS_NO_TITULO;
    const lista = telas.slice(0, TELAS_NO_TITULO).join(", ") + (sobram > 0 ? ` e mais ${sobram}` : "");
    return `${codigo} · ${modulo} · ${telas.length > 1 ? "telas" : "tela"} ${lista}`;
}

/* O que aparece com o mouse sobre o título */
export function escrever_dica({ telas, url }: Identificador): string {
    const link = url ? "Abrir a ficha na documentação da Senior" : "A extensão não tem o endereço da ficha";
    return telas.length > TELAS_NO_TITULO ? `${link}\nTelas: ${telas.join(", ")}` : link;
}
