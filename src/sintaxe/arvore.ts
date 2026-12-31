import { Token } from "./tokens";

/* Árvore da LSP. Cada nó tem os campos com nome, para quem analisa, e "filhos": tudo o que ele
 * contém (nós e tokens), na ordem do texto e sem faltar nada. Campo opcional é o que pode faltar
 * no fonte, por ser opcional na linguagem ou porque o código ainda está sendo digitado. */

interface Base {
    /* Offsets do primeiro e do último token do nó, sem o espaço e os comentários em volta */
    inicio: number;
    fim: number;
    filhos: Elemento[];
}

// * Comandos

export interface Programa extends Base {
    tipo: "programa";
    comandos: Comando[];
}

/* "{ ... }" ou "Inicio ... Fim" */
export interface Bloco extends Base {
    tipo: "bloco";
    abre: Token;
    comandos: Comando[];
    fecha?: Token;
}

export interface Se extends Base {
    tipo: "se";
    condicao?: Expressao;
    corpo?: Comando;
    senao?: Senao;
}

export interface Senao extends Base {
    tipo: "senao";
    corpo?: Comando;
}

export interface Enquanto extends Base {
    tipo: "enquanto";
    condicao?: Expressao;
    corpo?: Comando;
}

/* "Para (partida; condicao; passo) corpo" */
export interface Para extends Base {
    tipo: "para";
    partida?: Atribuicao | ComandoExpressao;
    condicao?: Expressao;
    passo?: Atribuicao | ComandoExpressao;
    corpo?: Comando;
}

/* "Definir Alfa aX[10];" ou "Definir Funcao X();" */
export interface Definir extends Base {
    tipo: "definir";
    variavel?: Variavel;
    funcao?: Assinatura;
}

/* Implementação: "Funcao X(); { ... }". Sem bloco depois do ";", fica sem corpo. */
export interface Funcao extends Base {
    tipo: "funcao";
    assinatura: Assinatura;
    corpo?: Bloco;
}

export interface Atribuicao extends Base {
    tipo: "atribuicao";
    alvo: Expressao;
    valor?: Expressao;
}

/* Chamada de função ou método, "nX++", ou expressão solta */
export interface ComandoExpressao extends Base {
    tipo: "comando_expressao";
    expressao: Expressao;
}

/* 'Cur_X.SQL "..."' */
export interface CursorSql extends Base {
    tipo: "cursor_sql";
    alvo: Membro;
    sql: Expressao;
}

export interface ExecSql extends Base {
    tipo: "execsql";
    sql?: Expressao;
}

/* "Regra 10;" */
export interface ChamaRegra extends Base {
    tipo: "regra";
    regra?: Expressao;
}

export interface VaPara extends Base {
    tipo: "vapara";
    rotulo?: Token;
}

/* "FimRegra:" */
export interface Rotulo extends Base {
    tipo: "rotulo";
    nome: Token;
}

/* "Pare;" ou "Continue;" */
export interface Desvio extends Base {
    tipo: "desvio";
    palavra: Token;
}

/* Um ";" sozinho */
export interface Vazio extends Base {
    tipo: "vazio";
}

/* Tokens que não formam comando nem expressão */
export interface Lixo extends Base {
    tipo: "lixo";
}

// * Partes de declaração

/* Variável, campo de tabela ou parâmetro */
export interface Variavel extends Base {
    tipo: "variavel";
    /* Em minúsculas: "alfa", "cursor", "interno.com.senior.g5..." */
    tipo_variavel: string;
    /* O tipo como está no fonte */
    tokens_tipo: Token[];
    /* "End": parâmetro de saída */
    end?: Token;
    nome?: Token;
    /* "[10]" */
    dimensoes: Dimensao[];
    /* Só em "Definir Tabela tX[10] = { ... }" */
    campos?: Campos;
}

export interface Dimensao extends Base {
    tipo: "dimensao";
    valor?: Expressao;
}

export interface Campos extends Base {
    tipo: "campos";
    variaveis: Variavel[];
    fecha?: Token;
}

/* "Funcao X(Numero nA, Numero End nB)" */
export interface Assinatura extends Base {
    tipo: "assinatura";
    nome?: Token;
    parametros?: Parametros;
}

export interface Parametros extends Base {
    tipo: "parametros";
    variaveis: Variavel[];
}

// * Expressões

/* Número ou texto entre aspas */
export interface Literal extends Base {
    tipo: "literal";
    token: Token;
}

/* Variável, função ou, como argumento, um tipo: AdicionarCampo("CodCli", Numero) */
export interface Nome extends Base {
    tipo: "nome";
    token: Token;
}

/* "objeto.nome" */
export interface Membro extends Base {
    tipo: "membro";
    objeto: Expressao;
    nome?: Token;
}

/* "objeto[indice]" */
export interface Indice extends Base {
    tipo: "indice";
    objeto: Expressao;
    indice?: Expressao;
}

export interface Chamada extends Base {
    tipo: "chamada";
    funcao: Expressao;
    argumentos: Expressao[];
}

export interface Binaria extends Base {
    tipo: "binaria";
    esquerda: Expressao;
    operador: Token;
    direita?: Expressao;
}

/* "-x" */
export interface Unaria extends Base {
    tipo: "unaria";
    operador: Token;
    operando?: Expressao;
}

/* "x++" */
export interface Incremento extends Base {
    tipo: "incremento";
    operando: Expressao;
    operador: Token;
}

export interface Parenteses extends Base {
    tipo: "parenteses";
    expressao?: Expressao;
}

export type Comando =
    | Bloco
    | Se
    | Senao
    | Enquanto
    | Para
    | Definir
    | Funcao
    | Atribuicao
    | ComandoExpressao
    | CursorSql
    | ExecSql
    | ChamaRegra
    | VaPara
    | Rotulo
    | Desvio
    | Vazio
    | Lixo;

export type Expressao =
    | Literal
    | Nome
    | Membro
    | Indice
    | Chamada
    | Binaria
    | Unaria
    | Incremento
    | Parenteses;

export type No =
    | Programa
    | Comando
    | Expressao
    | Variavel
    | Dimensao
    | Campos
    | Assinatura
    | Parametros;

export type Elemento = No | Token;

/* O que resolve um erro ou um aviso, quando se sabe. Quem monta a alteração é o correcoes.ts. */
export type Conserto =
    /* Pôr em "em" o primeiro dos textos que resolver */
    | { tipo: "por"; em: number; textos: string[] }
    /* Pôr a "\" que falta no fim da linha. "todas": os lugares do mesmo texto em que ela falta. */
    | { tipo: "por_barra"; em: number; todas: number[] }
    /* O texto sem fechar vai até "em" */
    | { tipo: "fechar_aspas"; em: number; aspa: string }
    /* Trocar o que está sublinhado */
    | { tipo: "trocar"; por: string }
    /* Trocar o nome sublinhado, em todos os lugares do fonte */
    | { tipo: "trocar_nome"; por: string }
    /* Acrescentar este "Definir ...;" */
    | { tipo: "definir"; comando: string };

export interface ErroDeSintaxe {
    mensagem: string;
    inicio: number;
    fim: number;
    conserto?: Conserto;
}

export interface Arvore {
    programa: Programa;
    /* Na ordem em que aparecem no texto */
    erros: ErroDeSintaxe[];
}

export function e_no(elemento: Elemento): elemento is No {
    return "filhos" in elemento;
}

export function primeiro_token(no: No): Token {
    let e: Elemento = no;
    while (e_no(e)) e = e.filhos[0];
    return e;
}

/* Passa por todos os nós e tokens, na ordem do texto. Se "visita" devolver false, não entra nos
 * filhos daquele nó. Sem recursão, para uma soma de milhares de parcelas não estourar a pilha. */
export function percorrer(raiz: No, visita: (elemento: Elemento) => boolean | void) {
    const pilha: Elemento[] = [raiz];
    for (let e = pilha.pop(); e; e = pilha.pop()) {
        const entra = visita(e) !== false;
        if (entra && e_no(e)) for (let i = e.filhos.length - 1; i >= 0; i--) pilha.push(e.filhos[i]);
    }
}

/* O texto da árvore como foi lido: igual ao fonte, caractere por caractere */
export function imprimir_original(programa: Programa): string {
    const partes: string[] = [];
    percorrer(programa, (e) => {
        if (e_no(e)) return;
        for (const espaco of e.antes) partes.push(espaco.texto);
        partes.push(e.texto);
    });
    return partes.join("");
}
