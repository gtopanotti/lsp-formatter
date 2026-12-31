import { Expressao } from "./arvore";
import { Ocorrencia, onde_foi_declarada } from "./ocorrencias";
import { Aviso, Fonte, Regra, VARIAVEL_DA_REGRA } from "./regras";
import { nome_da_variavel } from "./usos";

type Tipo = "Alfa" | "Numero" | "Data";

const TIPOS: { [tipo_variavel: string]: Tipo | undefined } = { alfa: "Alfa", numero: "Numero", data: "Data" };
const COMPARA = new Set(["=", "<>", "!=", "<", ">", "<=", ">="]);

/* Como passar para Alfa */
const CONVERSAO = { Numero: '"IntParaAlfa"', Data: '"ConverteMascara"' };

/* tipoErrado e textoSemDefinir. Só acusa quando os dois lados têm tipo certo: literal ou variável com
 * "Definir". O retorno de função e a coluna de cursor não têm. */
export function avisar_tipos({ texto, ocorrencias, nos }: Fonte, ligada: (regra: Regra) => boolean): Aviso[] {
    const avisos: Aviso[] = [];
    const tipos = new Tipos(ocorrencias);
    const sem_definir = new Set<string>();

    for (const { alvo, valor } of nos.atribuicoes) {
        const nome = nome_da_variavel(alvo);
        const do_valor = nome && valor && tipos.da_expressao(valor);
        if (!nome || !valor || !do_valor) continue;
        const escrito = texto.slice(nome.inicio, nome.fim);

        const do_alvo = tipos.da_expressao(alvo);
        if (do_alvo) {
            if (!ligada("tipoErrado") || (do_alvo === "Alfa") === (do_valor === "Alfa")) continue;
            const { inicio, fim } = valor;
            const mensagem =
                do_valor === "Alfa"
                    ? `"${escrito}" é ${do_alvo} e aqui recebe texto`
                    : `"${escrito}" é Alfa e aqui recebe ${do_valor}: converta antes, com ${CONVERSAO[do_valor]}`;
            avisos.push({ codigo: "tipoErrado", mensagem, inicio, fim });
        } else if (
            ligada("textoSemDefinir") &&
            do_valor === "Alfa" &&
            !tipos.declarada(nome.valor) &&
            VARIAVEL_DA_REGRA.test(escrito) &&
            !sem_definir.has(nome.valor)
        ) {
            sem_definir.add(nome.valor);
            avisos.push({
                codigo: "textoSemDefinir",
                mensagem: `"${escrito}" recebe texto, mas sem Definir ela é Numero: falta "Definir Alfa ${escrito};"`,
                inicio: nome.inicio,
                fim: nome.fim,
                conserto: { tipo: "definir", comando: `Definir Alfa ${escrito};` },
            });
        }
    }

    if (!ligada("tipoErrado")) return avisos;
    for (const { inicio, fim, esquerda, operador, direita } of nos.binarias) {
        const soma = operador.valor === "+";
        if (!direita || (!soma && !COMPARA.has(operador.valor))) continue;
        const a = tipos.da_expressao(esquerda);
        const b = tipos.da_expressao(direita);
        if (!a || !b || (a === "Alfa") === (b === "Alfa")) continue;
        const [numerico, tipo] = a === "Alfa" ? [direita, b] : [esquerda, a];
        const conversao = CONVERSAO[tipo as Exclude<Tipo, "Alfa">];
        avisos.push({
            codigo: "tipoErrado",
            mensagem: soma
                ? `Texto não soma com ${tipo}: converta antes, com ${conversao}`
                : `Comparação de texto com ${tipo}: os dois lados têm de ser do mesmo tipo`,
            inicio: soma ? numerico.inicio : inicio,
            fim: soma ? numerico.fim : fim,
        });
    }
    return avisos;
}

class Tipos {
    private readonly por_offset = new Map<number, Ocorrencia>();
    private readonly declaradas = new Map<string, Ocorrencia[]>();
    /* Soma de muitas parcelas é uma árvore funda, e cada nível é consultado também sozinho */
    private readonly lidos = new Map<Expressao, Tipo | undefined>();

    constructor(ocorrencias: Ocorrencia[]) {
        for (const o of ocorrencias) {
            if (o.especie !== "variavel") continue;
            if (o.papel === "uso") this.por_offset.set(o.inicio, o);
            else {
                const outras = this.declaradas.get(o.valor);
                if (outras) outras.push(o);
                else this.declaradas.set(o.valor, [o]);
            }
        }
    }

    declarada(valor: string): boolean {
        return this.declaradas.has(valor);
    }

    da_expressao(e: Expressao): Tipo | undefined {
        if (this.lidos.has(e)) return this.lidos.get(e);
        const tipo = this.ler(e);
        this.lidos.set(e, tipo);
        return tipo;
    }

    private ler(e: Expressao): Tipo | undefined {
        switch (e.tipo) {
            case "literal":
                return e.token.tipo === "texto" ? "Alfa" : "Numero";
            case "parenteses":
                return e.expressao ? this.da_expressao(e.expressao) : undefined;
            case "nome":
            case "indice":
                return this.da_variavel(e);
            case "binaria": {
                if (e.operador.valor !== "+" || !e.direita) return undefined;
                const a = this.da_expressao(e.esquerda);
                const b = this.da_expressao(e.direita);
                if (a === "Alfa" || b === "Alfa") return "Alfa";
                return a === "Numero" && b === "Numero" ? "Numero" : undefined;
            }
        }
        return undefined;
    }

    /* O tipo do "Definir" que vale naquele lugar. Declarada duas vezes com tipos diferentes, não se sabe. */
    private da_variavel(e: Expressao): Tipo | undefined {
        const nome = nome_da_variavel(e);
        const uso = nome && this.por_offset.get(nome.inicio);
        const declaradas = nome && this.declaradas.get(nome.valor);
        if (!uso || !declaradas) return undefined;
        const dono = onde_foi_declarada(uso, declaradas);
        const tipos = new Set<Tipo | undefined>();
        for (const { escopo, declarada } of declaradas)
            if (escopo === dono && declarada?.tipo === "variavel") tipos.add(TIPOS[declarada.tipo_variavel]);
        const [tipo] = tipos;
        return tipos.size === 1 ? tipo : undefined;
    }
}
