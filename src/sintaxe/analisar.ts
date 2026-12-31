import {
    Arvore,
    Assinatura,
    Atribuicao,
    Bloco,
    Campos,
    Comando,
    ComandoExpressao,
    Conserto,
    Dimensao,
    Elemento,
    ErroDeSintaxe,
    Expressao,
    Lixo,
    No,
    Parametros,
    Senao,
    Variavel,
} from "./arvore";
import { TIPOS_DE_VARIAVEL, Token, ler_tokens } from "./tokens";

/* Lê o fonte inteiro e sempre devolve uma árvore. O que não dá para entender vira um erro na
 * lista e, se sobrar token, um nó "lixo"; a leitura segue no comando seguinte. */
export function analisar(texto: string): Arvore {
    return new Analisador(texto).programa();
}

const PRECEDENCIA: { [operador: string]: number } = {
    ou: 1,
    e: 2,
    "=": 3,
    "<>": 3,
    "!=": 3,
    "<": 3,
    ">": 3,
    "<=": 3,
    ">=": 3,
    "+": 4,
    "-": 4,
    "*": 5,
    "/": 5,
    "%": 5,
};

/* Para a "binaria" não ler comparação nem E/OU: num índice não há, e em "tX[1 = 2;" o que falta é o "]" depois do 1 */
const SO_CONTAS = PRECEDENCIA["="];

/* Reservadas que só aparecem no começo de um comando ou no fim de um bloco: ao pular o que não
 * entendeu, a leitura para nelas. */
export const COMECO_DE_COMANDO = new Set([
    "definir",
    "funcao",
    "se",
    "senao",
    "enquanto",
    "para",
    "inicio",
    "fim",
    "execsql",
    "regra",
    "vapara",
    "pare",
    "continue",
]);

type Filho = Elemento | undefined;
type NoDoTipo<K extends No["tipo"]> = Extract<No, { tipo: K }>;
type CamposDoNo<K extends No["tipo"]> = Omit<NoDoTipo<K>, "tipo" | "inicio" | "fim" | "filhos">;

/* Monta um nó: os filhos na ordem do texto (os que faltam são ignorados) e os campos com nome */
function no<K extends No["tipo"]>(tipo: K, filhos: Filho[], campos: CamposDoNo<K>): NoDoTipo<K> {
    const presentes = filhos.filter((f): f is Elemento => f !== undefined);
    return {
        tipo,
        inicio: presentes[0].inicio,
        fim: presentes[presentes.length - 1].fim,
        filhos: presentes,
        ...campos,
    } as unknown as NoDoTipo<K>;
}

function contar_fechamentos(tokens: Token[]): number[] {
    const fechamentos = new Array<number>(tokens.length).fill(0);
    for (let i = tokens.length - 2; i >= 0; i--) {
        const tok = tokens[i];
        fechamentos[i] = fechamentos[i + 1];
        // * Depois de "." é nome de campo ("Cur_X.Fim")
        if (tok.tipo === "nome" || tok.tipo === "texto" || tokens[i - 1]?.texto === ".") continue;
        if (tok.valor === "}" || tok.valor === "fim") fechamentos[i]++;
        else if ((tok.valor === "{" || tok.valor === "inicio") && fechamentos[i]) fechamentos[i]--;
    }
    return fechamentos;
}

class Analisador {
    private readonly tokens: Token[];
    private readonly erros: ErroDeSintaxe[] = [];
    private readonly lugares_com_erro = new Set<number>();
    private pos = 0;
    /* Maior que 0 dentro de "(" e na condição de Se e Enquanto */
    private condicoes = 0;
    /* O que fecha cada bloco aberto até aqui: "}" ou "fim" */
    private readonly blocos: string[] = [];
    /* Por posição: quantos "}" e "Fim" dali em diante fecham blocos abertos antes dela */
    private readonly fechamentos: number[];
    /* Um comentário de bloco sem fechar escondeu o resto do arquivo */
    private readonly resto_comentado: boolean = false;

    constructor(texto: string) {
        this.tokens = ler_tokens(texto);
        this.fechamentos = contar_fechamentos(this.tokens);
        for (const tok of this.tokens) {
            for (const e of tok.antes)
                if (e.aberto && e.tipo === "comentario_bloco") {
                    const em = e.inicio + /^.*/.exec(e.texto)![0].trimEnd().length;
                    this.erro('Falta fechar o comentário com "*/"', e, { tipo: "por", em, textos: [" */"] });
                }
            const todas = tok.sem_barra ?? [];
            for (const em of todas)
                this.erro(
                    'Falta "\\" no fim da linha para o texto continuar na seguinte',
                    { inicio: em, fim: em },
                    { tipo: "por_barra", em, todas }
                );
            if (tok.aberto) this.erro("Falta fechar as aspas", tok, { tipo: "fechar_aspas", em: tok.fim, aspa: tok.texto[0] });
        }
        this.resto_comentado = this.tokens[this.tokens.length - 1].antes.some(
            (e) => e.aberto && e.tipo === "comentario_bloco"
        );
    }

    programa(): Arvore {
        const comandos = this.comandos();
        const fim_texto = this.avancar();
        const programa = no("programa", [...comandos, fim_texto], { comandos });
        this.erros.sort((a, b) => a.inicio - b.inicio);
        return { programa, erros: this.erros };
    }

    // * Tokens

    private get atual(): Token {
        return this.tokens[this.pos];
    }

    private get seguinte(): Token {
        return this.tokens[Math.min(this.pos + 1, this.tokens.length - 1)];
    }

    private avancar(): Token {
        return this.tokens[this.pos++];
    }

    /* Pontuação, operador ou palavra reservada com esse valor (em minúsculas) */
    private e(valor: string, tok = this.atual): boolean {
        return tok.valor === valor && tok.tipo !== "nome" && tok.tipo !== "texto";
    }

    private se_for(valor: string): Token | undefined {
        return this.e(valor) ? this.avancar() : undefined;
    }

    private exigir(valor: string): Token | undefined {
        const tok = this.se_for(valor);
        if (!tok) this.falta(`Esperando "${valor}"`, valor);
        return tok;
    }

    private acabou(): boolean {
        return this.atual.tipo === "fim_texto";
    }

    private em_outra_linha(tok = this.atual): boolean {
        return tok.antes.some((e) => e.texto.includes("\n"));
    }

    /* Fora de um texto, a "\" no fim da linha é o resto de um SQL que perdeu a aspa de abertura: as
     * linhas ligadas por ela contam como uma só, para não dar um erro em cada */
    private acabou_a_linha(tok = this.atual): boolean {
        return this.em_outra_linha(tok) && this.tokens[this.pos - 1]?.texto !== "\\";
    }

    private fecha_bloco(tok = this.atual): boolean {
        return this.e("}", tok) || this.e("fim", tok);
    }

    /* Onde o comando anterior não pode mais continuar */
    private comeca_comando(): boolean {
        const tok = this.atual;
        if (tok.tipo === "reservada") return COMECO_DE_COMANDO.has(tok.valor);
        return tok.tipo === "fim_texto" || this.e("{") || this.e("}") || this.comeca_atribuicao();
    }

    /* "nome =" ou "nome.campo =" no começo da linha: é outro comando, mesmo que o de cima esteja pela
     * metade ("nX =", "Se ("). Só não é se for o resto de uma condição, e aí vem o ")" dela. */
    private comeca_atribuicao(): boolean {
        if (this.atual.tipo !== "nome" || !this.acabou_a_linha()) return false;
        const { tokens } = this;
        let i = this.pos + 1;
        while (tokens[i].valor === "." && tokens[i + 1].tipo !== "fim_texto") i += 2;
        if (tokens[i].valor !== "=") return false;

        // * O limite é para não ir até o fim do arquivo em cada linha, se ele não tiver ";"
        const limite = Math.min(i + 500, tokens.length);
        for (let abertos = 0; i < limite && tokens[i].valor !== ";"; i++) {
            if (tokens[i].valor === "(") abertos++;
            else if (tokens[i].valor === ")" && --abertos < 0) return false;
        }
        return true;
    }

    /* Uma "Funcao X" com bloco aberto. Pode ser uma função implementada dentro de um "Se { ... }",
     * que existe em regra real, ou um bloco que ainda não foi fechado na função anterior: é este o
     * caso se, dali em diante, não houver fechamento para todos os blocos abertos. */
    private funcao_corta_bloco(): boolean {
        return this.e("funcao") && this.fechamentos[this.pos] < this.blocos.length;
    }

    // * Erros

    private erro(mensagem: string, onde: { inicio: number; fim: number }, conserto?: Conserto) {
        const { inicio, fim } = onde;
        if (this.resto_comentado && this.acabou()) return;
        // * O segundo erro no mesmo lugar é consequência do primeiro
        if (this.lugares_com_erro.has(inicio)) return;
        this.lugares_com_erro.add(inicio);
        this.erros.push(conserto ? { mensagem, inicio, fim, conserto } : { mensagem, inicio, fim });
    }

    /* Falta algo antes do token atual: acusa logo depois do token anterior, que é onde se digita. "textos" é o que
     * pode ser posto ali, quando se sabe. */
    private falta(mensagem: string, ...textos: string[]) {
        const anterior: Token | undefined = this.tokens[this.pos - 1];
        // * A aspa que falta levou o resto da linha, e com ele o ")" e o ";"
        if (anterior?.aberto) return;
        const onde = anterior ? anterior.fim : this.atual.inicio;
        this.erro(mensagem, { inicio: onde, fim: onde }, textos.length ? { tipo: "por", em: onde, textos } : undefined);
    }

    /* Junta num nó o que não faz parte de nada, até um ponto em que dá para continuar */
    private lixo(ate: (tok: Token) => boolean): Lixo | undefined {
        const tokens: Token[] = [];
        while (!this.comeca_comando() && !ate(this.atual)) tokens.push(this.avancar());
        return tokens.length ? no("lixo", tokens, {}) : undefined;
    }

    // * Comandos

    /* Até o fim do arquivo ou, dentro de um bloco, até algo que o feche */
    private comandos(): Comando[] {
        const comandos: Comando[] = [];
        while (!this.acabou()) {
            if (this.blocos.length && (this.fecha_bloco() || this.funcao_corta_bloco())) break;
            comandos.push(this.comando());
        }
        return comandos;
    }

    private comando(): Comando {
        const tok = this.atual;
        if (this.e(";")) return no("vazio", [this.avancar()], {});
        if (this.e("{") || this.e("inicio")) return this.bloco();
        if (tok.tipo === "reservada")
            switch (tok.valor) {
                case "definir":
                    return this.definir();
                case "funcao":
                    return this.funcao();
                case "se":
                    return this.se();
                case "senao":
                    this.erro('"Senao" sem um "Se" antes', tok);
                    return this.senao();
                case "enquanto":
                    return this.enquanto();
                case "para":
                    return this.para();
                case "execsql": {
                    const palavra = this.avancar();
                    const sql = this.expressao_exigida();
                    return no("execsql", [palavra, sql, ...this.fim_de_comando()], { sql });
                }
                case "regra": {
                    const palavra = this.avancar();
                    const regra = this.expressao_exigida();
                    return no("regra", [palavra, regra, ...this.fim_de_comando()], { regra });
                }
                case "vapara": {
                    const palavra = this.avancar();
                    const rotulo = this.nome("Esperando o rótulo");
                    return no("vapara", [palavra, rotulo, ...this.fim_de_comando()], { rotulo });
                }
                case "pare":
                case "continue": {
                    const palavra = this.avancar();
                    return no("desvio", [palavra, ...this.fim_de_comando()], { palavra });
                }
            }
        if (tok.tipo === "nome" && this.e(":", this.seguinte)) {
            const nome = this.avancar();
            return no("rotulo", [nome, this.avancar(), this.se_for(";")], { nome });
        }

        const simples = this.comando_simples();
        if (simples) return simples;

        this.erro(`"${tok.texto}" não era esperado aqui`, tok);
        const perdidos = [this.avancar()];
        while (!this.comeca_comando() && !this.acabou_a_linha()) {
            perdidos.push(this.avancar());
            if (this.e(";", perdidos[perdidos.length - 1])) break;
        }
        return no("lixo", perdidos, {});
    }

    /* Atribuição, chamada, incremento ou 'Cur_X.SQL "..."' */
    private comando_simples(): Comando | undefined {
        const alvo = this.posfixa();
        if (!alvo) return undefined;

        if (alvo.tipo === "membro" && alvo.nome?.valor === "sql" && this.comeca_sql()) {
            const sql = this.expressao() as Expressao;
            // * O ERP aceita sem o ";"
            return no("cursor_sql", [alvo, sql, ...this.fim_de_comando(true)], { alvo, sql });
        }

        const comando = this.atribuicao_ou_expressao(alvo);
        const metodo =
            comando.tipo === "comando_expressao" &&
            comando.expressao.tipo === "chamada" &&
            comando.expressao.funcao.tipo === "membro";
        const resto = this.fim_de_comando(metodo).filter((f): f is Elemento => f !== undefined);
        if (resto.length) {
            comando.filhos.push(...resto);
            comando.fim = resto[resto.length - 1].fim;
        }
        return comando;
    }

    private comeca_sql(): boolean {
        if (this.atual.tipo === "texto") return true;
        return this.atual.tipo === "nome" && !this.em_outra_linha();
    }

    private atribuicao_ou_expressao(alvo: Expressao): Atribuicao | ComandoExpressao {
        if (this.e("=") && (alvo.tipo === "nome" || alvo.tipo === "membro" || alvo.tipo === "indice")) {
            const igual = this.avancar();
            const valor = this.expressao_exigida();
            return no("atribuicao", [alvo, igual, valor], { alvo, valor });
        }
        const expressao = this.binaria(alvo, 0);
        return no("comando_expressao", [expressao], { expressao });
    }

    /* O ";" e, antes dele, o que tiver sobrado na linha sem fazer sentido */
    private fim_de_comando(opcional = false): Filho[] {
        let tok = this.se_for(";");
        if (tok) return [tok];
        if (opcional && (this.comeca_comando() || this.em_outra_linha() || this.atual.tipo === "nome")) return [];

        this.falta('Esperando ";"', ";");
        const lixo = this.lixo((t) => this.e(";", t) || this.acabou_a_linha(t));
        tok = this.acabou_a_linha() ? undefined : this.se_for(";");
        return [lixo, tok];
    }

    private bloco(): Bloco {
        const abre = this.avancar();
        const esperado = abre.valor === "{" ? "}" : "fim";
        this.blocos.push(esperado);
        const comandos = this.comandos();
        this.blocos.pop();

        // * Fechamento trocado ("{ ... Fim;") só é deste bloco se nenhum de fora estiver esperando por ele
        let fecha: Token | undefined;
        if (this.fecha_bloco() && (this.e(esperado) || !this.blocos.includes(this.atual.valor))) {
            fecha = this.avancar();
            if (fecha.valor !== esperado) {
                const por = esperado === "}" ? "}" : "Fim";
                this.erro(`"${abre.texto}" fechado com "${fecha.texto}"`, fecha, { tipo: "trocar", por });
            }
        } else this.erro(`"${abre.texto}" sem fechar`, abre);

        return no("bloco", [abre, ...comandos, fecha, fecha && this.se_for(";")], { abre, comandos, fecha });
    }

    /* O comando que pertence a um Se, Senao, Enquanto ou Para */
    private corpo(): Comando | undefined {
        if (this.acabou() || this.fecha_bloco() || this.e("senao") || this.e("funcao")) {
            this.falta("Esperando um comando");
            return undefined;
        }
        return this.comando();
    }

    private se(): Comando {
        const palavra = this.avancar();
        const condicao = this.condicao();
        const corpo = this.corpo();
        const senao = this.e("senao") ? this.senao() : undefined;
        return no("se", [palavra, condicao, corpo, senao], { condicao, corpo, senao });
    }

    private senao(): Senao {
        const palavra = this.avancar();
        const corpo = this.corpo();
        return no("senao", [palavra, corpo], { corpo });
    }

    private enquanto(): Comando {
        const palavra = this.avancar();
        const condicao = this.condicao();
        const corpo = this.corpo();
        return no("enquanto", [palavra, condicao, corpo], { condicao, corpo });
    }

    private para(): Comando {
        const parte = () => {
            const alvo = this.posfixa();
            if (!alvo) this.falta("Esperando uma expressão");
            return alvo && this.atribuicao_ou_expressao(alvo);
        };
        const palavra = this.avancar();
        const abre = this.exigir("(");
        const partida = abre && parte();
        const sep1 = abre && this.exigir(";");
        const condicao = sep1 && this.expressao();
        if (sep1 && !condicao) this.falta("Esperando uma expressão");
        const sep2 = sep1 && this.exigir(";");
        const passo = sep2 && parte();
        const fecha = sep2 && this.exigir(")");
        const corpo = this.corpo();
        return no("para", [palavra, abre, partida, sep1, condicao, sep2, passo, fecha, corpo], {
            partida,
            condicao,
            passo,
            corpo,
        });
    }

    // * Declarações

    private definir(): Comando {
        const palavra = this.avancar();
        if (this.e("funcao") && !this.em_outra_linha()) {
            const funcao = this.assinatura();
            return no("definir", [palavra, funcao, ...this.fim_de_comando()], { funcao });
        }
        const variavel = this.em_outra_linha() ? undefined : this.variavel();
        if (!variavel) this.falta("Esperando o tipo da variável");
        const resto = this.fim_de_comando(variavel?.campos !== undefined);
        return no("definir", [palavra, variavel, ...resto], { variavel });
    }

    private funcao(): Comando {
        const assinatura = this.assinatura();
        const ponto_virgula = this.exigir(";");
        const corpo = this.e("{") || this.e("inicio") ? this.bloco() : undefined;
        return no("funcao", [assinatura, ponto_virgula, corpo], { assinatura, corpo });
    }

    private assinatura(): Assinatura {
        const palavra = this.avancar();
        const nome = this.nome("Esperando o nome da função");
        const parametros = nome && this.parametros();
        return no("assinatura", [palavra, nome, parametros], { nome, parametros });
    }

    private parametros(): Parametros | undefined {
        const abre = this.exigir("(");
        if (!abre) return undefined;
        const { filhos, itens } = this.lista_ate_fechar(() => this.variavel(), "Esperando um parâmetro");
        return no("parametros", [abre, ...filhos], { variaveis: itens });
    }

    /* "Alfa aX[10]", "Numero End nX", "interno.com.senior.X wsX", "Tabela tX[5] = { Numero nY; }" */
    private variavel(): Variavel | undefined {
        const tokens_tipo: Token[] = [];
        if (TIPOS_DE_VARIAVEL.has(this.atual.valor)) tokens_tipo.push(this.avancar());
        else if (this.atual.tipo === "nome") {
            tokens_tipo.push(this.avancar());
            while (this.e(".")) {
                tokens_tipo.push(this.avancar());
                const parte = this.nome("Esperando um nome", true);
                if (parte) tokens_tipo.push(parte);
            }
        } else return undefined;

        const saida = this.atual.valor === "end" && this.seguinte.tipo === "nome";
        const end = saida ? this.avancar() : undefined;
        const nome = this.nome("Esperando o nome da variável");
        const dimensoes: Dimensao[] = [];
        while (nome && this.e("[")) {
            const abre = this.avancar();
            const valor = this.expressao_exigida(SO_CONTAS);
            dimensoes.push(no("dimensao", [abre, valor, this.exigir("]")], { valor }));
        }

        const tipo_variavel = tokens_tipo.map((t) => t.valor).join("");
        const igual = nome && tipo_variavel === "tabela" ? this.se_for("=") : undefined;
        const campos = igual && this.campos();
        return no("variavel", [...tokens_tipo, end, nome, ...dimensoes, igual, campos], {
            tipo_variavel,
            tokens_tipo,
            end,
            nome,
            dimensoes,
            campos,
        });
    }

    private campos(): Campos | undefined {
        if (!this.e("{") && !this.e("inicio")) {
            this.falta("Esperando os campos da tabela");
            return undefined;
        }
        const abre = this.avancar();
        const filhos: Filho[] = [abre];
        const variaveis: Variavel[] = [];
        // * "Calcular(", "Cur_X." ou "nX++" no lugar de um campo: a tabela não foi fechada
        while (!this.comeca_comando() && !["(", ".", "[", "++", "--"].includes(this.seguinte.valor)) {
            const variavel = this.variavel();
            if (variavel) variaveis.push(variavel);
            const lixo = variavel ? undefined : this.lixo((t) => this.e(";", t));
            if (lixo) this.erro("Esperando um campo da tabela", lixo);
            filhos.push(variavel, lixo, this.exigir(";"));
        }
        const fecha = this.fecha_bloco() ? this.avancar() : undefined;
        if (!fecha) this.erro(`"${abre.texto}" sem fechar`, abre);
        return no("campos", [...filhos, fecha], { variaveis, fecha });
    }

    /* Nome de variável, função ou rótulo, na mesma linha do que vem antes. Depois de "." vale também
     * palavra reservada ("Cur_X.Fim"): é nome de campo. */
    private nome(mensagem: string, depois_do_ponto = false): Token | undefined {
        const { tipo } = this.atual;
        if (!this.em_outra_linha() && (tipo === "nome" || (depois_do_ponto && tipo === "reservada")))
            return this.avancar();
        this.falta(mensagem);
        return undefined;
    }

    // * Expressões

    private expressao_exigida(minima = 0): Expressao | undefined {
        const expressao = this.comeca_atribuicao() ? undefined : this.expressao(minima);
        if (!expressao) this.falta("Esperando uma expressão");
        return expressao;
    }

    private condicao(): Expressao | undefined {
        this.condicoes++;
        const expressao = this.expressao_exigida();
        this.condicoes--;
        return expressao;
    }

    private expressao(minima = 0): Expressao | undefined {
        const esquerda = this.posfixa();
        return esquerda && this.binaria(esquerda, minima);
    }

    /* Continua uma expressão com os operadores de precedência maior que "minima" */
    private binaria(esquerda: Expressao, minima: number): Expressao {
        for (;;) {
            const tok = this.atual;
            const trocado = this.operador_do_sql();
            const precedencia =
                trocado || tok.tipo === "operador" || tok.tipo === "reservada"
                    ? PRECEDENCIA[trocado?.toLowerCase() ?? tok.valor]
                    : undefined;
            if (precedencia === undefined || precedencia <= minima) return esquerda;
            if (trocado)
                this.erro(`"${tok.texto}" só existe no SQL: aqui use "${trocado}"`, tok, { tipo: "trocar", por: trocado });

            const operador = this.avancar();
            const operando = this.comeca_atribuicao() ? undefined : this.posfixa();
            if (!operando) this.falta("Esperando uma expressão");
            const direita = operando && this.binaria(operando, precedencia);
            esquerda = no("binaria", [esquerda, operador, direita], { esquerda, operador, direita });
        }
    }

    /* "AND" ou "OR" no lugar de "E" ou "OU": lido como o operador, para dar só este erro. Tem de estar entre
     * dois valores e fora do resto de um SQL que perdeu as aspas, que é onde ele estaria certo. */
    private operador_do_sql(): "E" | "OU" | undefined {
        const { tipo, valor } = this.atual;
        if (tipo !== "nome" || (valor !== "and" && valor !== "or") || !this.condicoes) return undefined;
        const { seguinte } = this;
        if (seguinte.tipo !== "nome" && seguinte.tipo !== "numero" && seguinte.tipo !== "texto" && !this.e("(", seguinte))
            return undefined;
        return valor === "and" ? "E" : "OU";
    }

    /* Um valor e o que vem colado nele: ".campo", "[indice]", "(argumentos)", "++" */
    private posfixa(): Expressao | undefined {
        let expressao = this.primaria();
        while (expressao) {
            const objeto: Expressao = expressao;
            if (this.e("++") || this.e("--")) {
                const operador = this.avancar();
                expressao = no("incremento", [objeto, operador], { operando: objeto, operador });
                continue;
            }
            if (objeto.tipo !== "nome" && objeto.tipo !== "membro" && objeto.tipo !== "indice") break;

            if (this.e(".")) {
                const ponto = this.avancar();
                const nome = this.nome('Esperando um nome depois do "."', true);
                expressao = no("membro", [objeto, ponto, nome], { objeto, nome });
            } else if (this.e("[")) {
                const abre = this.avancar();
                const indice = this.expressao_exigida(SO_CONTAS);
                expressao = no("indice", [objeto, abre, indice, this.exigir("]")], { objeto, indice });
            } else if (this.e("(")) {
                const abre = this.avancar();
                const { filhos, itens } = this.lista_ate_fechar(() => this.expressao(), "Esperando um argumento");
                expressao = no("chamada", [objeto, abre, ...filhos], { funcao: objeto, argumentos: itens });
            } else break;
        }
        return expressao;
    }

    private primaria(): Expressao | undefined {
        const tok = this.atual;
        if (tok.tipo === "numero" || tok.tipo === "texto")
            return no("literal", [this.avancar()], { token: tok });
        if (tok.tipo === "nome" || TIPOS_DE_VARIAVEL.has(tok.valor))
            return no("nome", [this.avancar()], { token: tok });
        if (this.e("(")) {
            const abre = this.avancar();
            const expressao = this.condicao();
            return no("parenteses", [abre, expressao, this.exigir(")")], { expressao });
        }
        if (this.e("-") || this.e("+")) {
            const operador = this.avancar();
            const operando = this.posfixa();
            if (!operando) this.falta("Esperando uma expressão");
            return no("unaria", [operador, operando], { operador, operando });
        }
        return undefined;
    }

    /* Itens separados por vírgula, já dentro do "(", até o ")". Devolve também as vírgulas, o ")"
     * e o que não deu para entender. Só fica o primeiro erro da lista: sem o ")", ela segue pelas
     * linhas de baixo, e cada vírgula delas daria mais um. */
    private lista_ate_fechar<T extends No>(item: () => T | undefined, mensagem: string) {
        const erros_antes = this.erros.length;
        const filhos: Filho[] = [];
        const itens: T[] = [];
        while (!this.e(")")) {
            const lido = this.comeca_atribuicao() ? undefined : item();
            if (lido) {
                itens.push(lido);
                filhos.push(lido);
            } else this.falta(mensagem, ...(itens.length ? [] : [")"]));

            if (!this.e(",") && !this.e(")")) {
                if (lido) this.falta('Esperando "," ou ")"', ")", ",");
                filhos.push(this.lixo((t) => this.e(",", t) || this.e(")", t) || this.e(";", t)));
            }
            const virgula = this.se_for(",");
            if (!virgula) break;
            filhos.push(virgula);
        }
        filhos.push(this.exigir(")"));
        this.erros.splice(erros_antes + 1);
        return { filhos, itens };
    }
}
