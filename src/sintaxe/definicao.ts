import { Arvore, Assinatura, e_no, percorrer } from "./arvore";
import { Token } from "./tokens";

export interface Trecho {
    inicio: number;
    fim: number;
}

export interface DefinicaoDeFuncao {
    /* O nome da função na posição consultada */
    origem: Trecho;
    /* As implementações com esse nome; sem nenhuma no fonte, os "Definir Funcao" */
    destinos: { trecho: Trecho; nome: Trecho }[];
}

/* Definição da função cujo nome está no offset: numa chamada "X(...)", no "Definir Funcao X" ou na
 * própria implementação. Variável, campo e método com o mesmo nome não contam. */
export function achar_definicao_de_funcao(arvore: Arvore, offset: number): DefinicaoDeFuncao | undefined {
    const implementacoes: { trecho: Trecho; nome: Token }[] = [];
    const declaracoes: { trecho: Trecho; nome: Token }[] = [];
    let origem: Token | undefined;

    const consultar = (nome: Token) => {
        if (!origem && nome.inicio <= offset && offset <= nome.fim) origem = nome;
    };
    const anotar = (lista: typeof declaracoes, { nome }: Assinatura, trecho?: Trecho) => {
        if (!nome) return;
        consultar(nome);
        lista.push({ trecho: trecho ?? nome, nome });
    };

    percorrer(arvore.programa, (e) => {
        if (!e_no(e)) return;
        if (e.tipo === "funcao") anotar(implementacoes, e.assinatura, e);
        else if (e.tipo === "definir" && e.funcao) anotar(declaracoes, e.funcao);
        else if (e.tipo === "chamada" && e.funcao.tipo === "nome") consultar(e.funcao.token);
    });

    if (!origem) return undefined;
    const { valor } = origem;
    const com_o_nome = (lista: typeof declaracoes) => lista.filter((f) => f.nome.valor === valor);
    const implementadas = com_o_nome(implementacoes);
    const achadas = implementadas.length ? implementadas : com_o_nome(declaracoes);
    if (!achadas.length) return undefined;

    const so_offsets = ({ inicio, fim }: Trecho): Trecho => ({ inicio, fim });
    return {
        origem: so_offsets(origem),
        destinos: achadas.map((f) => ({ trecho: so_offsets(f.trecho), nome: so_offsets(f.nome) })),
    };
}
