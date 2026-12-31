import { Arvore, Bloco, Comando, ErroDeSintaxe, Funcao, No, e_no, percorrer, primeiro_token } from "./arvore";
import { colunas, nivel_a_mais } from "./margem";
import { Trecho } from "./ocorrencias";
import { Token, e_comentario } from "./tokens";

/* O pedaço do fonte a formatar quando se pede só uma parte dele. São sempre linhas inteiras, com comandos e
 * comentários inteiros e vizinhos, todos do mesmo nível: por isso o trecho pode ser lido e formatado sozinho, como
 * se fosse um arquivo, e nada em volta dele muda de linha. */
export interface TrechoDoFonte extends Trecho {
    /* O espaço que vai antes de todas as linhas depois de formatado */
    margem: string;
    /* Por que não é seguro formatar o trecho */
    erro?: ErroDeSintaxe;
}

/* Um comando ou um comentário entre comandos */
interface Item extends Trecho {
    comando?: Comando;
}

/* Comandos no mesmo nível de indentação */
interface Lista extends Trecho {
    itens: Item[];
    nivel: number;
    /* O comando que contém a lista. No nível do arquivo não há. */
    dono?: No;
    bloco?: Bloco;
}

/* O trecho com os comandos e comentários que a seleção toca, ou undefined se ela só tem espaço. Uma seleção dentro
 * de um bloco fica nos comandos dele; a que pega o cabeçalho, o "}" ou o "Senao" leva o comando inteiro. Quem divide
 * a linha com um comando do trecho entra também. */
export function ampliar_selecao(
    texto: string,
    arvore: Arvore,
    selecao: Trecho,
    tamanho_tab: number
): TrechoDoFonte | undefined {
    const { inicio, fim } = sem_espaco_nas_pontas(texto, selecao);
    const caminho: { lista: Lista; primeiro: number; ultimo: number }[] = [];
    for (let lista: Lista | undefined = lista_do_programa(arvore); lista; ) {
        const tocados = lista.itens.flatMap((item, i) => (item.inicio < fim && item.fim > inicio ? [i] : []));
        if (!tocados.length) return undefined;
        const [primeiro] = tocados;
        caminho.push({ lista, primeiro, ultimo: tocados[tocados.length - 1] });

        const { comando } = lista.itens[primeiro];
        const dentro: Lista[] = tocados.length === 1 && comando ? listas_do_comando(comando, lista.nivel) : [];
        lista = dentro.find((l) => l.inicio <= inicio && fim <= l.fim);
    }

    // * Se a linha tem algo de fora da lista ("Se (nX = 1) nY = 2;"), vai o comando que contém a lista. A do
    // * arquivo sempre serve.
    for (;;) {
        const { lista, primeiro, ultimo } = caminho.pop()!;
        const linhas = linhas_inteiras(texto, lista.itens, primeiro, ultimo);
        if (!linhas) continue;
        return {
            ...linhas,
            margem: escolher_margem(texto, lista, linhas, tamanho_tab),
            erro: achar_erro(texto, arvore, linhas, [...caminho.map((c) => c.lista), lista]),
        };
    }
}

/* Os comandos e comentários que cabem inteiros nas linhas, em grupos de vizinhos do mesmo nível. Do comando que não
 * cabe, como um "Se" de que só se pegou o cabeçalho e o começo do bloco, vão os de dentro que cabem. */
export function comandos_que_cabem(
    texto: string,
    arvore: Arvore,
    linhas: Trecho,
    tamanho_tab: number
): TrechoDoFonte[] {
    const cabe = ({ inicio, fim }: Trecho) => inicio >= linhas.inicio && fim <= linhas.fim;
    const trechos: TrechoDoFonte[] = [];
    const procurar = (listas: Lista[]) => {
        const lista = listas[listas.length - 1];
        const { itens, nivel } = lista;
        for (let i = 0; i < itens.length; i++) {
            let depois = i;
            while (depois < itens.length && cabe(itens[depois])) depois++;
            if (depois > i) {
                const trecho = linhas_so_dos_itens(texto, itens.slice(i, depois));
                if (trecho)
                    trechos.push({
                        ...trecho,
                        margem: escolher_margem(texto, lista, trecho, tamanho_tab),
                        erro: achar_erro(texto, arvore, trecho, listas),
                    });
                i = depois - 1;
                continue;
            }
            const { inicio, fim, comando } = itens[i];
            if (comando && inicio < linhas.fim && fim > linhas.inicio)
                for (const dentro of listas_do_comando(comando, nivel)) procurar([...listas, dentro]);
        }
    };
    procurar([lista_do_programa(arvore)]);
    return trechos;
}

/* As linhas da seleção e as que completam os comandos em que ela começa e termina, sem os outros comandos que eles
 * contêm: de um "Se", só vai o cabeçalho ou o "} Senao {" que a seleção toca. */
export function linhas_da_selecao(texto: string, arvore: Arvore, selecao: Trecho): Trecho {
    const { inicio, fim } = sem_espaco_nas_pontas(texto, selecao);
    const primeira = parte_do_comando(texto, arvore, inicio);
    const ultima = parte_do_comando(texto, arvore, Math.max(inicio, fim - 1));
    return {
        inicio: inicio_da_linha(texto, Math.min(inicio, primeira?.inicio ?? inicio)),
        fim: fim_da_linha(texto, Math.max(fim, ultima?.fim ?? fim)),
    };
}

/* O comentário ou o pedaço do comando que está no offset, entre as listas de comandos que ele contém */
function parte_do_comando(texto: string, arvore: Arvore, offset: number): Trecho | undefined {
    const tem = (t: Trecho) => t.inicio <= offset && offset < t.fim;
    let lista = lista_do_programa(arvore);
    for (;;) {
        const item = lista.itens.find(tem);
        if (!item) return undefined;
        const dentro = item.comando ? listas_do_comando(item.comando, lista.nivel) : [];
        const seguinte = dentro.find(tem);
        if (seguinte) {
            lista = seguinte;
            continue;
        }
        const antes = dentro.filter((l) => l.fim <= offset).pop();
        const depois = dentro.find((l) => l.inicio > offset);
        return sem_espaco_nas_pontas(texto, { inicio: antes?.fim ?? item.inicio, fim: depois?.inicio ?? item.fim });
    }
}

/* A função em que o cursor está, contando as linhas inteiras em que ela começa e termina. Com uma dentro da outra,
 * a de dentro. */
export function funcao_no_cursor(texto: string, arvore: Arvore, offset: number): Funcao | undefined {
    let achada: Funcao | undefined;
    percorrer(arvore.programa, (e) => {
        if (!e_no(e)) return false;
        if (e.tipo === "funcao" && inicio_da_linha(texto, e.inicio) <= offset && offset <= fim_da_linha(texto, e.fim))
            achada = e;
        return true;
    });
    return achada;
}

// * Linhas

function inicio_da_linha(texto: string, offset: number): number {
    return offset ? texto.lastIndexOf("\n", offset - 1) + 1 : 0;
}

/* Antes da quebra */
function fim_da_linha(texto: string, offset: number): number {
    const quebra = texto.indexOf("\n", offset);
    if (quebra < 0) return texto.length;
    return quebra > offset && texto[quebra - 1] === "\r" ? quebra - 1 : quebra;
}

function comeca_a_linha(texto: string, offset: number): boolean {
    return !texto.slice(inicio_da_linha(texto, offset), offset).trim();
}

function indentacao(texto: string, offset: number): string {
    return /^[^\S\n]*/.exec(texto.slice(inicio_da_linha(texto, offset), offset))![0];
}

function sem_espaco_nas_pontas(texto: string, { inicio, fim }: Trecho): Trecho {
    while (inicio < fim && !texto[fim - 1].trim()) fim--;
    while (inicio < fim && !texto[inicio].trim()) inicio++;
    return { inicio, fim };
}

function acaba_a_linha(texto: string, offset: number): boolean {
    return !texto.slice(offset, fim_da_linha(texto, offset)).trim();
}

/* As linhas em que só há itens destes, sem os das pontas que dividem a linha com outra coisa */
function linhas_so_dos_itens(texto: string, itens: Item[]): Trecho | undefined {
    const primeiro = itens.find(({ inicio }) => comeca_a_linha(texto, inicio));
    const ultimo = [...itens].reverse().find(({ fim }) => acaba_a_linha(texto, fim));
    if (!primeiro || !ultimo || ultimo.inicio < primeiro.inicio) return undefined;
    return { inicio: inicio_da_linha(texto, primeiro.inicio), fim: fim_da_linha(texto, ultimo.fim) };
}

/* As linhas dos itens, mais os que estiverem nelas. Undefined se a linha tem algo que não é da lista. */
function linhas_inteiras(texto: string, itens: Item[], primeiro: number, ultimo: number): Trecho | undefined {
    while (!comeca_a_linha(texto, itens[primeiro].inicio)) if (--primeiro < 0) return undefined;
    while (!acaba_a_linha(texto, itens[ultimo].fim)) if (++ultimo === itens.length) return undefined;
    return {
        inicio: inicio_da_linha(texto, itens[primeiro].inicio),
        fim: fim_da_linha(texto, itens[ultimo].fim),
    };
}

// * Listas de comandos

/* "fecha" é o token que vem depois do último comando, e leva os comentários do fim da lista */
function listar_itens(comandos: Comando[], fecha?: Token): Item[] {
    const itens: Item[] = [];
    const comentarios = (tok: Token) => {
        for (const e of tok.antes) if (e_comentario(e)) itens.push({ inicio: e.inicio, fim: e.fim });
    };
    for (const comando of comandos) {
        const tok = primeiro_token(comando);
        comentarios(tok);
        const { inicio, fim } = comando;
        // * O ";" sozinho é escrito junto do que vem antes dele
        if (comando.tipo === "vazio" && itens.length && !tok.antes.some(e_comentario)) itens[itens.length - 1].fim = fim;
        else itens.push({ inicio, fim, comando });
    }
    if (fecha) comentarios(fecha);
    return itens;
}

function lista_do_programa({ programa }: Arvore): Lista {
    const fim_texto = programa.filhos[programa.filhos.length - 1] as Token;
    return { itens: listar_itens(programa.comandos, fim_texto), nivel: 0, inicio: 0, fim: fim_texto.fim };
}

/* As listas que estão logo dentro do comando, com os níveis que o formatador usa */
function listas_do_comando(comando: Comando, nivel: number): Lista[] {
    switch (comando.tipo) {
        case "bloco":
            return lista_do_corpo(comando, comando, nivel);
        case "se":
            return [
                ...lista_do_corpo(comando, comando.corpo, nivel),
                ...(comando.senao ? listas_do_comando(comando.senao, nivel) : []),
            ];
        case "senao": {
            const { corpo } = comando;
            // * "Senao Se (...)" fica no mesmo nível
            if (corpo?.tipo === "se" && !primeiro_token(corpo).antes.some(e_comentario))
                return listas_do_comando(corpo, nivel);
            return lista_do_corpo(comando, corpo, nivel);
        }
        case "enquanto":
        case "para":
        case "funcao":
            return lista_do_corpo(comando, comando.corpo, nivel);
        default:
            return [];
    }
}

function lista_do_corpo(dono: Comando, corpo: Comando | undefined, nivel: number): Lista[] {
    if (!corpo || corpo.tipo === "vazio") return [];
    if (corpo.tipo !== "bloco") {
        const { inicio, fim } = corpo;
        return [{ itens: [{ inicio, fim, comando: corpo }], nivel: nivel + 1, dono, inicio, fim }];
    }
    const { abre, comandos, fecha } = corpo;
    return [
        {
            itens: listar_itens(comandos, fecha),
            nivel: nivel + 1,
            dono,
            bloco: corpo,
            inicio: abre.fim,
            fim: fecha ? fecha.inicio : corpo.fim,
        },
    ];
}

// * Margem

/* A dos vizinhos, com os mesmos espaços ou tabulações, para o trecho não ficar torto no meio de um código que ainda
 * não foi formatado; no código já formatado, é a que "Formatar Documento" daria. Vizinhos são os outros comandos da
 * lista: o de cima e o de baixo, se estão na mesma coluna, ou então os da coluna em que está a maioria. Sem nenhum, a
 * referência é a linha do comando que contém a lista. */
function escolher_margem(texto: string, { itens, nivel, dono }: Lista, trecho: Trecho, tamanho_tab: number): string {
    const coluna = (margem: string) => colunas(margem, tamanho_tab);
    const de_fora = itens.filter(
        ({ inicio, fim, comando }) =>
            comando && (fim <= trecho.inicio || inicio >= trecho.fim) && comeca_a_linha(texto, inicio)
    );
    let vizinhas = de_fora.map(({ inicio }) => indentacao(texto, inicio));
    const embaixo = de_fora.findIndex(({ inicio }) => inicio >= trecho.fim);
    if (embaixo > 0 && coluna(vizinhas[embaixo - 1]) === coluna(vizinhas[embaixo])) vizinhas = [vizinhas[embaixo]];
    if (!vizinhas.length && dono) {
        const margem = indentacao(texto, dono.inicio);
        vizinhas = [margem + nivel_a_mais(margem, tamanho_tab)];
    }

    const contagem = new Map<number, number>();
    const vezes = (margem: string) => contagem.get(coluna(margem)) ?? 0;
    for (const margem of vizinhas) contagem.set(coluna(margem), vezes(margem) + 1);
    // * No empate, a coluna que o formatador daria
    let escolhida = "\t".repeat(nivel);
    for (const margem of vizinhas)
        if (vezes(margem) > vezes(escolhida) || coluna(margem) === coluna(escolhida)) escolhida = margem;
    return escolhida;
}

// * Erro

/* O erro que impede de formatar: um dentro do trecho ou um bloco fora do lugar em volta dele, porque aí não se sabe a
 * que bloco cada "}" pertence e o trecho poderia sair com os níveis trocados. Erro em outro lugar não atrapalha: o
 * trecho é lido sozinho, e a margem vem dos vizinhos. */
function achar_erro(texto: string, arvore: Arvore, trecho: Trecho, listas: Lista[]): ErroDeSintaxe | undefined {
    const { erros, programa } = arvore;
    const dentro = erros.find((e) => e.inicio <= trecho.fim && e.fim >= trecho.inicio);
    if (dentro) return dentro;

    const aberto = listas.find((l) => l.bloco && !l.bloco.fecha)?.bloco;
    // * Num comentário sem fechar que esconde o resto do arquivo, o erro é só o dele
    if (aberto) return erros.find((e) => e.inicio === aberto.inicio) ?? erros[0];

    // * Um "}" ou "Fim" a mais, abaixo, pode ser falta de um "{" no trecho. Numa função seguinte, o problema é dela.
    const sobra = erros.find((e) => e.inicio > trecho.fim && /^(\}|fim)$/i.test(texto.slice(e.inicio, e.fim)));
    const em_outra_funcao = (e: ErroDeSintaxe) =>
        programa.comandos.some((c) => c.tipo === "funcao" && c.inicio > trecho.fim && c.inicio < e.inicio);
    return sobra && !em_outra_funcao(sobra) ? sobra : undefined;
}
