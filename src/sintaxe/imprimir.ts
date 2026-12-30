import {
    Bloco,
    Chamada,
    Comando,
    Definir,
    Elemento,
    Expressao,
    Funcao,
    No,
    Para,
    Parametros,
    Programa,
    Se,
    Variavel,
    e_no,
    percorrer,
    primeiro_token,
} from "./arvore";
import { conferir_texto } from "./conferir";
import { colunas, nivel_a_mais } from "./margem";
import { Espaco, Token, e_comentario, ler_tokens, reservada_legivel } from "./tokens";

/* Escreve o código formatado a partir da árvore, sem alterá-la. O que muda em relação ao original é
 * só isto, e o conferir.ts confere:
 * - o espaço entre os tokens: indentação, quebra de linha e o espaço em volta de operador;
 * - as maiúsculas das palavras reservadas;
 * - o ";" que falta depois de "Fim" e de "AbrirCursor()";
 * - o alinhamento da "\" no texto em várias linhas e, no SQL, o que o "formatar_sql" fizer. Sem o
 *   "formatar_sql", nenhum texto muda.
 * Comentário fica onde estava: entre os mesmos tokens e na mesma linha do que vem antes dele. Só o
 * que vem logo depois do "{" ou do "Inicio" vai para a linha de baixo. */

export interface OpcoesDeImpressao {
    eol: "\n" | "\r\n";
    tamanho_tab: number;
    /* Recebe o SQL sem as aspas e sem as "\" e devolve formatado, com "\n" entre as linhas e tabulação
     * na indentação, ou undefined para não mexer nele. Sem esta opção, todo texto entre aspas fica como está,
     * inclusive a "\" e a indentação das linhas dele. */
    formatar_sql?: (sql: string) => string | undefined;
    /* O espaço antes de todas as linhas, quando o que se formata é um trecho do documento */
    margem?: string;
}

export function imprimir(programa: Programa, opcoes: OpcoesDeImpressao): string {
    return new Impressor(opcoes).programa(programa);
}

/* Comandos no mesmo nível de indentação, com o que decide a quebra de linha antes do próximo */
interface Lista {
    nivel: number;
    vazia: boolean;
    /* O que foi escrito por último não aceita linha em branco depois: cabeçalho (Se, Senao, Enquanto,
     * Para, Funcao) ou corpo de um Se que ainda vai ter Senao */
    colada: boolean;
    /* O último item foi um "Definir", sem comentário depois */
    depois_de_definir: boolean;
}

const LARGURA_MINIMA = 100;

function nova_lista(nivel: number): Lista {
    return { nivel, vazia: true, colada: false, depois_de_definir: false };
}

/* O comando sem os outros comandos que ele contém. Num bloco, sobram os delimitadores. */
function partes_do_comando(comando: Comando): Elemento[] {
    if (comando.tipo === "bloco") return comando.filhos.filter((f) => !e_no(f));
    const corpo = "corpo" in comando ? comando.corpo : undefined;
    const senao = comando.tipo === "se" ? comando.senao : undefined;
    return comando.filhos.filter((f) => f !== corpo && f !== senao);
}

/* Há comentário entre os tokens, sem contar o que vem antes do primeiro */
function tem_comentario_dentro(partes: Elemento[]): boolean {
    const primeiro = e_no(partes[0]) ? primeiro_token(partes[0]) : partes[0];
    let achou = false;
    for (const parte of partes) {
        const visita = (e: Elemento) => {
            if (e_no(e)) return e.tipo !== "campos" && !achou;
            if (e !== primeiro && e.antes.some(e_comentario)) achou = true;
        };
        if (e_no(parte)) percorrer(parte, visita);
        else visita(parte);
    }
    return achou;
}

class Impressor {
    private readonly partes: string[] = [];
    /* Nível da linha em que está o comando que está sendo escrito */
    private nivel = 0;
    /* Onde entram os comentários que vierem agora */
    private lista_dos_comentarios = nova_lista(0);
    /* Token que já teve o espaço e os comentários de antes dele escritos */
    private separado?: Token;
    /* O comando tem comentário no meio: as quebras de linha dele ficam, porque o comentário quase
     * sempre fala da linha em que está */
    private mantem_linhas = false;

    private readonly margem: string;
    private readonly indentacao: string;

    constructor(private readonly opcoes: OpcoesDeImpressao) {
        this.margem = opcoes.margem ?? "";
        this.indentacao = nivel_a_mais(this.margem, opcoes.tamanho_tab);
    }

    programa(programa: Programa): string {
        const lista = nova_lista(0);
        this.lista(programa.comandos, lista);
        // * O espaço no fim do arquivo não é escrito
        this.comentarios(programa.filhos[programa.filhos.length - 1] as Token);
        return this.partes.join("");
    }

    // * Espaço, quebras e comentários

    private quebra(nivel: number, linhas = 1): string {
        // * O arquivo não começa com linha em branco
        if (!this.partes.length) return this.margem;
        return this.opcoes.eol.repeat(linhas) + this.margem + this.indentacao.repeat(nivel);
    }

    /* Os comentários que vêm antes de um comando ou de um fechamento de bloco. O que estava na mesma linha
     * do anterior continua nela. Devolve quantas quebras de linha há depois do último. */
    private comentarios(tok: Token): number {
        const lista = this.lista_dos_comentarios;
        let quebras = 0;
        for (const e of tok.antes) {
            if (!e_comentario(e)) {
                quebras += e.texto.split("\n").length - 1;
                continue;
            }
            if (lista.vazia) this.partes.push(this.quebra(lista.nivel));
            else if (!quebras) this.partes.push(" ");
            else this.partes.push(this.quebra(lista.nivel, quebras > 1 && !lista.colada ? 2 : 1));
            this.partes.push(e.texto);
            lista.vazia = false;
            lista.depois_de_definir = false;
            quebras = 0;
        }
        return quebras;
    }

    /* Vai para a linha de um comando novo. Entre dois comandos fica no máximo uma linha em branco. */
    private comecar(tok: Token, lista: Lista, { bloco = false, atribuicao = false } = {}) {
        // * Depois de "Se (a) Se (b) x;" não fica linha em branco
        const depois_de_se_aninhado = this.lista_dos_comentarios !== lista;
        const quebras = this.comentarios(tok);
        // * "Definir Alfa aX; aX = "";" pode ficar numa linha só
        const na_mesma_linha = atribuicao && lista.depois_de_definir && !quebras;
        const pula_linha = quebras > 1 && !bloco && !lista.vazia && !lista.colada && !depois_de_se_aninhado;
        this.partes.push(na_mesma_linha ? " " : this.quebra(lista.nivel, pula_linha ? 2 : 1));
        lista.vazia = lista.colada = lista.depois_de_definir = false;
        this.nivel = lista.nivel;
        this.separado = tok;
    }

    private escrever(tok: Token, espaco: string, texto = tok.texto) {
        if (tok !== this.separado) this.separar(tok.antes, espaco);
        this.partes.push(texto);
    }

    /* O que vai entre dois tokens do mesmo comando. Sem comentário, é o espaço pedido. */
    private separar(antes: Espaco[], pedido: string) {
        // * Ao lado de comentário, no máximo um espaço
        const ao_lado = antes.some(e_comentario) ? pedido.slice(0, 1) : pedido;
        let espaco = ao_lado;
        for (const e of antes) {
            if (e_comentario(e)) {
                this.partes.push(espaco, e.texto);
                espaco = ao_lado;
            } else if (this.mantem_linhas && e.texto.includes("\n")) espaco = this.quebra(this.nivel + 1);
            else if (antes.length > 1) espaco = " ";
        }
        this.partes.push(espaco);
    }

    // * Comandos

    private lista(comandos: Comando[], lista: Lista) {
        this.lista_dos_comentarios = lista;
        for (const comando of comandos) this.lista_dos_comentarios = this.comando(comando, lista) ?? lista;
    }

    /* Escreve o comando na lista. Se ele termina num Se sem Senao ("Se (a) Se (b) x;"), devolve a lista
     * do mais interno: os comentários que vierem depois ficam no nível dele. */
    private comando(comando: Comando, lista: Lista): Lista | undefined {
        const primeiro = primeiro_token(comando);
        // * O ";" sozinho fica junto do que vem antes: em "Se (nX = 1);" é o corpo
        if (comando.tipo === "vazio" && !primeiro.antes.some(e_comentario)) {
            this.ponto_e_virgula_solto(primeiro);
            return undefined;
        }

        this.comecar(primeiro, lista, {
            bloco: comando.tipo === "bloco",
            atribuicao: comando.tipo === "atribuicao",
        });
        const partes = partes_do_comando(comando);
        this.mantem_linhas = tem_comentario_dentro(partes);

        switch (comando.tipo) {
            case "bloco":
                this.bloco(comando, lista.nivel);
                return undefined;
            case "se":
                return this.se(comando, lista);
            case "enquanto":
                this.cabecalho(comando.filhos[0] as Token, comando.condicao);
                return this.corpo(comando.corpo, lista);
            case "para":
                this.cabecalho_do_para(comando, partes);
                return this.corpo(comando.corpo, lista);
            case "senao":
                return this.senao(comando.filhos[0] as Token, comando.corpo, lista);
            case "funcao":
                this.funcao(comando, lista);
                return undefined;
            case "definir":
                this.definir(comando, lista);
                return undefined;
            case "atribuicao":
                this.atribuicao(comando.filhos, "");
                break;
            case "comando_expressao":
                this.expressao(comando.expressao, "");
                break;
            case "cursor_sql": {
                const inicio = this.partes.length;
                this.expressao(comando.alvo, "");
                const alvo = this.partes.slice(inicio).join("").split("\n").pop()!;
                this.sql(comando.sql, " ", alvo.length);
                break;
            }
            case "execsql":
                this.palavra(comando.filhos[0] as Token, "");
                if (comando.sql) this.sql(comando.sql, " ", "ExecSql".length);
                break;
            case "regra":
                this.palavra(comando.filhos[0] as Token, "");
                if (comando.regra) this.expressao(comando.regra, " ");
                break;
            case "vapara":
                this.palavra(comando.filhos[0] as Token, "");
                if (comando.rotulo) this.escrever(comando.rotulo, "  ");
                break;
            case "desvio":
                this.palavra(comando.palavra, "");
                break;
            case "rotulo":
                this.escrever(comando.nome, "");
                this.escrever(comando.filhos[1] as Token, "");
                break;
            case "vazio":
            case "lixo":
                for (const tok of comando.filhos) this.escrever(tok as Token, " ");
                return undefined;
        }
        this.ponto_e_virgula(comando);
        return undefined;
    }

    private palavra(tok: Token, espaco: string) {
        this.escrever(tok, espaco, reservada_legivel(tok.valor));
    }

    /* O ";" do fim do comando. Só falta onde a linguagem aceita, e aí fica faltando, menos depois do
     * "AbrirCursor()". */
    private ponto_e_virgula(comando: Comando) {
        const ultimo = comando.filhos[comando.filhos.length - 1];
        if (!e_no(ultimo) && ultimo.valor === ";") this.escrever(ultimo, "");
        else if (
            comando.tipo === "comando_expressao" &&
            comando.expressao.tipo === "chamada" &&
            comando.expressao.funcao.tipo === "membro" &&
            comando.expressao.funcao.nome?.valor === "abrircursor" &&
            !comando.expressao.argumentos.length
        )
            this.partes.push(";");
    }

    private bloco(bloco: Bloco, nivel: number) {
        this.palavra(bloco.abre, "");
        this.lista(bloco.comandos, nova_lista(nivel + 1));
        if (bloco.fecha) this.fechar(bloco.fecha, bloco.filhos[bloco.filhos.length - 1], nivel);
    }

    /* "}" ou "Fim;" na linha dele. Depois do "Fim" o ";" é sempre escrito. */
    private fechar(fecha: Token, ultimo: Elemento, nivel: number) {
        this.comentarios(fecha);
        this.partes.push(this.quebra(nivel), reservada_legivel(fecha.valor));
        this.nivel = nivel;
        if (ultimo !== fecha && !e_no(ultimo)) this.ponto_e_virgula_solto(ultimo);
        else if (fecha.valor === "fim") this.partes.push(";");
    }

    /* O ";" que não é do comando que está sendo escrito: vem depois de um fechamento ou de um campo */
    private ponto_e_virgula_solto(tok: Token) {
        this.mantem_linhas = tok.antes.some(e_comentario);
        this.escrever(tok, "");
    }

    private cabecalho(tok: Token, condicao?: Expressao) {
        this.palavra(tok, "");
        if (condicao) this.expressao(condicao, primeiro_token(condicao).texto === "(" ? "" : " ");
    }

    private cabecalho_do_para(para: Para, partes: Elemento[]) {
        partes.forEach((parte, i) => {
            if (!i) this.palavra(parte as Token, "");
            else if (!e_no(parte)) this.escrever(parte, "");
            else {
                const espaco = parte === para.partida ? "" : " ";
                if (parte.tipo === "atribuicao") this.atribuicao(parte.filhos, espaco);
                else if (parte.tipo === "comando_expressao") this.expressao(parte.expressao, espaco);
                else this.expressao(parte as Expressao, espaco);
            }
        });
        this.partes.push(" ");
    }

    private se(se: Se, lista: Lista): Lista | undefined {
        this.cabecalho(se.filhos[0] as Token, se.condicao);
        const aberta = this.corpo(se.corpo, lista);
        if (!se.senao) return aberta ?? lista;

        lista.colada = true;
        this.lista_dos_comentarios = lista;
        const tok = se.senao.filhos[0] as Token;
        this.comecar(tok, lista);
        return this.senao(tok, se.senao.corpo, lista);
    }

    private senao(tok: Token, corpo: Comando | undefined, lista: Lista): Lista | undefined {
        this.partes.push(reservada_legivel(tok.valor), " ");
        if (corpo?.tipo !== "se" || primeiro_token(corpo).antes.some(e_comentario)) return this.corpo(corpo, lista);

        // * "Senao Se (...)" fica na mesma linha e no mesmo nível
        this.nivel = lista.nivel;
        this.separado = primeiro_token(corpo);
        this.mantem_linhas = tem_comentario_dentro(partes_do_comando(corpo));
        const continuacao = { ...nova_lista(lista.nivel), vazia: false };
        return this.se(corpo, continuacao);
    }

    /* O comando de um Se, Senao, Enquanto ou Para. Os comentários até ele ficam no nível do cabeçalho; ele,
     * se não for um bloco, vai para a linha de baixo, um nível para dentro. */
    private corpo(corpo: Comando | undefined, lista: Lista): Lista | undefined {
        lista.colada = true;
        this.lista_dos_comentarios = lista;
        let aberta: Lista | undefined;
        if (corpo) aberta = this.comando(corpo, corpo.tipo === "bloco" ? lista : nova_lista(lista.nivel + 1));
        lista.colada = false;
        return aberta;
    }

    // * Declarações

    private funcao(funcao: Funcao, lista: Lista) {
        const { assinatura, corpo } = funcao;
        this.assinatura(assinatura.filhos, "");
        const ponto_virgula = funcao.filhos[1];
        if (ponto_virgula && !e_no(ponto_virgula)) this.escrever(ponto_virgula, "");
        lista.colada = true;
        this.lista_dos_comentarios = lista;
        if (corpo) this.comando(corpo, lista);
    }

    private assinatura(filhos: Elemento[], espaco: string) {
        const [tok, ...resto] = filhos;
        this.palavra(tok as Token, espaco);
        for (const filho of resto) {
            if (e_no(filho)) this.parametros(filho as Parametros);
            else this.escrever(filho, " ");
        }
    }

    private parametros(parametros: Parametros) {
        this.itens(parametros.filhos, (variavel, espaco) => this.variavel(variavel as Variavel, espaco));
    }

    private definir(definir: Definir, lista: Lista) {
        const { variavel, funcao } = definir;
        this.palavra(definir.filhos[0] as Token, "");
        if (funcao) this.assinatura(funcao.filhos, " ");
        if (variavel) this.variavel(variavel, " ");
        const campos = variavel?.campos;
        if (!campos) {
            this.ponto_e_virgula(definir);
            lista.depois_de_definir = true;
            return;
        }

        const { nivel } = lista;
        const abre = campos.filhos[0] as Token;
        this.lista_dos_comentarios = lista;
        this.comecar(abre, lista, { bloco: true });
        this.palavra(abre, "");
        const dentro = (this.lista_dos_comentarios = nova_lista(nivel + 1));
        for (const filho of campos.filhos.slice(1)) {
            if (filho === campos.fecha) continue;
            if (e_no(filho)) {
                this.comecar(primeiro_token(filho), dentro);
                this.mantem_linhas = tem_comentario_dentro([filho]);
                if (filho.tipo === "variavel") this.variavel(filho, "");
            } else this.ponto_e_virgula_solto(filho);
        }
        const ultimo = definir.filhos[definir.filhos.length - 1];
        if (campos.fecha) this.fechar(campos.fecha, e_no(ultimo) ? campos.fecha : ultimo, nivel);
        this.lista_dos_comentarios = lista;
    }

    /* "Alfa aX[10]", "Numero End nX", "interno.com.empresa.X wsX" ou, da tabela, até o "=" */
    private variavel(variavel: Variavel, espaco: string) {
        variavel.tokens_tipo.forEach((tok, i) => {
            if (tok.tipo === "reservada" && !i) this.palavra(tok, espaco);
            else this.escrever(tok, i ? "" : espaco);
        });
        for (const filho of variavel.filhos.slice(variavel.tokens_tipo.length)) {
            if (!e_no(filho)) this.escrever(filho, " ");
            else if (filho.tipo === "dimensao") this.itens(filho.filhos, (e, s) => this.expressao(e as Expressao, s));
        }
    }

    // * Expressões

    private atribuicao(filhos: Elemento[], espaco: string) {
        const [alvo, igual, valor] = filhos;
        this.expressao(alvo as Expressao, espaco);
        this.escrever(igual as Token, " ");
        if (valor && e_no(valor) && valor.tipo !== "lixo") this.expressao(valor as Expressao, " ");
    }

    private expressao(expressao: Expressao, espaco: string) {
        switch (expressao.tipo) {
            case "literal": {
                const { token } = expressao;
                this.escrever(token, espaco, token.tipo === "texto" ? this.texto(token) : token.texto);
                return;
            }
            case "nome":
                this.escrever(expressao.token, espaco);
                return;
            case "membro":
                this.expressao(expressao.objeto, espaco);
                for (const filho of expressao.filhos.slice(1)) this.escrever(filho as Token, "");
                return;
            case "indice":
                this.expressao(expressao.objeto, espaco);
                this.itens(expressao.filhos.slice(1), (e, s) => this.expressao(e as Expressao, s));
                return;
            case "chamada":
                this.chamada(expressao, espaco);
                return;
            case "parenteses":
                this.itens(expressao.filhos, (e, s) => this.expressao(e as Expressao, s), espaco);
                return;
            case "incremento":
                this.expressao(expressao.operando, espaco);
                this.escrever(expressao.operador, "");
                return;
            case "unaria":
                this.escrever(expressao.operador, espaco);
                // * "- -1": juntos, os dois sinais viram o "--"
                if (expressao.operando)
                    this.expressao(expressao.operando, expressao.operando.tipo === "unaria" ? " " : "");
                return;
            case "binaria": {
                // * Sem recursão do lado esquerdo: uma soma pode ter milhares de parcelas
                const binarias = [expressao];
                let esquerda: Expressao = expressao.esquerda;
                for (; esquerda.tipo === "binaria"; esquerda = esquerda.esquerda) binarias.push(esquerda);
                this.expressao(esquerda, espaco);
                for (const { operador, direita } of binarias.reverse()) {
                    this.escrever(operador, " ");
                    if (direita) this.expressao(direita, " ");
                }
            }
        }
    }

    private chamada(chamada: Chamada, espaco: string) {
        const { funcao, argumentos } = chamada;
        this.expressao(funcao, espaco);
        const com_sql = funcao.tipo === "nome" && funcao.token.valor === "execsqlex";
        this.itens(chamada.filhos.slice(1), (argumento, separador) => {
            const e = argumento as Expressao;
            if (com_sql && e === argumentos[0]) this.sql(e, separador, "ExecSqlEx".length);
            // * Um tipo como argumento: AdicionarCampo("CodCli", Numero)
            else if (e.tipo === "nome" && e.token.tipo === "reservada") this.palavra(e.token, separador);
            else this.expressao(e, separador);
        });
    }

    /* Uma lista entre "(" e ")" ou entre "[" e "]": sem espaço por dentro, e um depois de cada vírgula */
    private itens(filhos: Elemento[], item: (no: No, espaco: string) => void, espaco = "") {
        let depois_de_virgula = false;
        filhos.forEach((filho, i) => {
            if (e_no(filho)) item(filho, depois_de_virgula ? " " : "");
            else this.escrever(filho, i ? "" : espaco);
            depois_de_virgula = !e_no(filho) && filho.texto === ",";
        });
    }

    // * Texto e SQL

    /* Texto em várias linhas: as "\" ficam alinhadas, e a tabulação que indenta a linha vira espaços. O
     * resto do conteúdo não muda. */
    private texto(tok: Token): string {
        if (!this.opcoes.formatar_sql || !tok.texto.includes("\n")) return tok.texto;
        const linhas = tok.texto.slice(1, -1).split("\n");
        const ultima = linhas.length - 1;
        // * Com comentário depois da "\", fica como está
        if (linhas.some((linha, i) => i < ultima && !/\\\s*$/.test(linha))) return tok.texto;
        const em_espacos = (trecho: string) => trecho.replace(/\t/g, " ".repeat(this.opcoes.tamanho_tab));
        const lidas = linhas.map((linha, i) => {
            const sem_barra = i < ultima ? linha.replace(/\\\s*$/, "") : linha;
            const [, indentacao, conteudo, sobra] = /^(\s*)(.*?)(\s*)$/s.exec(sem_barra)!;
            return (
                (i ? em_espacos(indentacao) : indentacao) + conteudo + (i < ultima ? em_espacos(sobra) : sobra)
            );
        });
        return tok.texto[0] + this.alinhar(lidas).join(this.opcoes.eol) + tok.texto[0];
    }

    /* Completa as linhas até a mesma largura, um múltiplo da tabulação, e põe a "\" em todas menos na última */
    private alinhar(linhas: string[]): string[] {
        if (linhas.length < 2) return linhas;
        const { tamanho_tab } = this.opcoes;
        const maior = linhas.reduce((n, linha) => Math.max(n, linha.length), LARGURA_MINIMA);
        const largura = Math.ceil(maior / tamanho_tab) * tamanho_tab;
        return linhas.map((linha, i) => (i < linhas.length - 1 ? linha.padEnd(largura) + "\\" : linha));
    }

    /* O SQL de um cursor, ExecSql ou ExecSqlEx. "antes" é o tamanho do que vem antes do espaço ou do "("
     * e da aspa: as outras linhas do SQL ficam alinhadas com a primeira. */
    private sql(sql: Expressao, espaco: string, antes: number) {
        const formatado = sql.tipo === "literal" && sql.token.tipo === "texto" && this.sql_formatado(sql.token, antes);
        if (formatado) this.escrever(sql.token, espaco, formatado);
        else this.expressao(sql, espaco);
    }

    private sql_formatado(tok: Token, antes: number): string | undefined {
        const { formatar_sql, tamanho_tab } = this.opcoes;
        const conteudo = tok.texto.slice(1, -1).replace(/\r\n/g, "\n").replace(/\\[^\S\n]*(?=\n)/g, "");
        const formatado = formatar_sql?.(conteudo);
        if (formatado === undefined) return undefined;

        const margem = " ".repeat(antes + 2 + colunas(this.margem, tamanho_tab) + this.nivel * tamanho_tab);
        const linhas = formatado.split("\n").map((linha) => {
            const texto = linha.trimStart();
            const indentacao = linha.slice(0, linha.length - texto.length);
            return (margem + indentacao.replace(/\t/g, " ".repeat(tamanho_tab)) + texto).trimEnd();
        });
        const texto = this.alinhar(linhas).join(this.opcoes.eol).slice(margem.length);
        const pronto = tok.texto[0] + texto + tok.texto[0];
        // * Se o SQL saiu diferente, fica o que o usuário escreveu
        return conferir_texto(tok, ler_tokens(pronto)[0], true) ? pronto : undefined;
    }
}
