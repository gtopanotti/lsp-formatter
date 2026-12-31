import { Arvore, Chamada, CursorSql, Expressao, Membro, Variavel, e_no, percorrer } from "./arvore";
import { ler_select } from "./colunas_do_select";
import { ler_parametro } from "./funcoes";
import { NosDoFonte, colher_nos } from "./nos_do_fonte";
import { Trecho, listar_ocorrencias, onde_foi_declarada } from "./ocorrencias";
import { texto_do_sql } from "./partes_do_sql";
import { dimensoes_legiveis } from "./simbolos";
import { tabelas_do_from } from "./tabelas_do_from";
import { Token, conteudo_do_texto, reservada_legivel } from "./tokens";

/* O que pode vir depois do "." de um cursor, de uma lista, de uma tabela ou de um serviço */
export interface MembroDoObjeto {
    /* "campo" é coluna de cursor ou campo de lista, de tabela ou de serviço */
    tipo: "metodo" | "propriedade" | "campo";
    nome: string;
    /* Parâmetros do método, tipo do campo ou, na coluna, de onde ela vem no SELECT */
    detalhe: string;
    /* Onde o campo foi criado, para o hover: "Numero nPos", "SELECT E140NFV.CodEmp FROM E140NFV" */
    origem?: string;
}

/* O que vem antes do ".": em "wsCli.Dados[1].", a variável wsCli e o caminho ["dados"] */
export interface Objeto {
    raiz: Token;
    /* Em minúsculas e sem os índices */
    caminho: string[];
}

const metodo = (nome: string, detalhe = "()"): MembroDoObjeto => ({ tipo: "metodo", nome, detalhe });
const propriedade = (nome: string): MembroDoObjeto => ({ tipo: "propriedade", nome, detalhe: "" });

const DO_CURSOR = [
    metodo("AbrirCursor"),
    metodo("Proximo"),
    metodo("FecharCursor"),
    propriedade("SQL"),
    propriedade("Achou"),
    propriedade("NaoAchou"),
];

const E_DO_CURSOR = new Set(DO_CURSOR.map(({ nome }) => nome.toLowerCase()));

/* Só os que regra real usa: a lista não está no catálogo das nativas */
const DA_LISTA = [
    metodo("DefinirCampos"),
    metodo("AdicionarCampo", "(Nome, Tipo)"),
    metodo("EfetivarCampos"),
    metodo("Adicionar"),
    metodo("Editar"),
    metodo("Gravar"),
    metodo("Excluir"),
    metodo("Limpar"),
    metodo("Primeiro"),
    metodo("Proximo"),
    metodo("Chave", "(Nome)"),
    metodo("SetarChave"),
    metodo("VaiParaChave"),
    propriedade("FDA"),
];

/* O objeto antes do "." que está no índice, ou undefined se não for um nome ("1.", "Definir interno.") */
export function ler_objeto(tokens: Token[], ponto: number): Objeto | undefined {
    const caminho: string[] = [];
    for (let i = ponto - 1; i >= 0; i--) {
        for (let abertos = 0; i >= 0; i--) {
            if (tokens[i].valor === "]") abertos++;
            else if (tokens[i].valor === "[") abertos--;
            else if (!abertos) break;
        }
        const nome: Token | undefined = tokens[i];
        if (tokens[i - 1]?.valor !== ".") {
            const e_tipo = tokens[i - 1]?.valor === "definir";
            return nome?.tipo === "nome" && !e_tipo ? { raiz: nome, caminho } : undefined;
        }
        if (nome.tipo !== "nome" && nome.tipo !== "reservada") return undefined;
        caminho.unshift(nome.valor);
        i--;
    }
    return undefined;
}

/* O mesmo para um nó da árvore */
function objeto_do_membro({ objeto }: Membro): Objeto | undefined {
    const caminho: string[] = [];
    for (let e: Expressao = objeto; ; e = e.objeto) {
        if (e.tipo === "nome") return { raiz: e.token, caminho };
        if (e.tipo === "membro" && e.nome) caminho.unshift(e.nome.valor);
        else if (e.tipo !== "indice") return undefined;
    }
}

/* O campo ou a coluna cujo nome está no offset, com onde foi criado */
export function achar_campo(texto: string, arvore: Arvore, offset: number) {
    let achado: Membro | undefined;
    percorrer(arvore.programa, (e) => {
        if (e.inicio > offset || e.fim < offset) return false;
        if (e_no(e) && e.tipo === "membro" && e.nome && e.nome.inicio <= offset && offset <= e.nome.fim) achado = e;
        return true;
    });
    const nome = achado?.nome;
    const objeto = achado && objeto_do_membro(achado);
    if (!nome || !objeto) return undefined;
    const membro = listar_membros(texto, arvore, objeto).find((m) => m.origem && m.nome.toLowerCase() === nome.valor);
    return membro?.origem ? { nome, origem: membro.origem } : undefined;
}

/* Os membros do objeto, sem repetir: os que o arquivo permite conhecer e, se faltar algum, também os que
 * ele já usa com esse objeto. "offset" é o do cursor: o nome que ele toca é o que se quer completar. */
export function listar_membros(texto: string, arvore: Arvore, objeto: Objeto, offset = -1): MembroDoObjeto[] {
    const { raiz, caminho } = objeto;
    const { iguais, declaradas } = achar_variavel(arvore, raiz);
    const nos = colher_nos(arvore);
    const e_dele = (m: Membro) => {
        const dono = objeto_do_membro(m);
        return dono !== undefined && iguais.has(dono.raiz.inicio) && dono.caminho.join(".") === caminho.join(".");
    };

    const { membros, completos } = caminho.length
        ? { membros: [], completos: false }
        : membros_do_tipo(texto, arvore, raiz, declaradas, {
              sqls: nos.cursores.filter((c) => e_dele(c.alvo)),
              campos: nos.chamadas.filter(
                  ({ funcao }) => funcao.tipo === "membro" && funcao.nome?.valor === "adicionarcampo" && e_dele(funcao)
              ),
          });

    const usados: MembroDoObjeto[] = [];
    if (!completos) {
        const chamadas = new Map(nos.chamadas.map((c) => [c.funcao, c]));
        for (const m of nos.membros) {
            if (!m.nome || (m.nome.inicio <= offset && offset <= m.nome.fim) || !e_dele(m)) continue;
            const chamada = chamadas.get(m);
            const nome = m.nome.texto;
            if (chamada) usados.push(metodo(nome, chamada.argumentos.length ? "(...)" : "()"));
            else usados.push({ tipo: "campo", nome, detalhe: "" });
        }
    }

    const por_nome = new Map<string, MembroDoObjeto>();
    for (const m of [...membros, ...usados])
        if (!por_nome.has(m.nome.toLowerCase())) por_nome.set(m.nome.toLowerCase(), m);
    return [...por_nome.values()];
}

export interface ColunaDeFora {
    /* O "Cur_X.CodEmp" */
    membro: Membro;
    coluna: Token;
    /* As colunas que o cursor tem ali */
    colunas: string[];
    /* O último SELECT acima */
    select: CursorSql;
}

/* As colunas que o fonte lê de um cursor e que nenhum dos SELECT que podem valer ali traz. Só quando se sabe o nome de
 * todas as que ele traz. "grupo_de" diz qual é a variável que está no offset; undefined se não se sabe. */
export function achar_colunas_de_fora(
    texto: string,
    arvore: Arvore,
    { cursores, membros, chamadas }: NosDoFonte,
    grupo_de: (offset: number) => number | undefined
): ColunaDeFora[] {
    const sqls = new Map<number, CursorSql[]>();
    for (const c of cursores) {
        const grupo = c.alvo.objeto.tipo === "nome" ? grupo_de(c.alvo.objeto.token.inicio) : undefined;
        if (grupo !== undefined) sqls.set(grupo, [...(sqls.get(grupo) ?? []), c]);
    }
    const lidos = new Map<CursorSql, string[] | undefined>();
    const ler = (c: CursorSql) => {
        if (!lidos.has(c)) {
            const { colunas, completa } = ler_select(texto, c.sql);
            const nomes = colunas.flatMap(({ nome }) => nome ?? []);
            // * Conta ou função sem apelido: o nome quem dá é o banco
            lidos.set(c, completa && nomes.length && nomes.length === colunas.length ? nomes : undefined);
        }
        return lidos.get(c);
    };
    const metodos = new Set<Expressao>(chamadas.map((c) => c.funcao));

    const de_fora: ColunaDeFora[] = [];
    for (const membro of membros) {
        const { objeto, nome } = membro;
        if (objeto.tipo !== "nome" || !nome || metodos.has(membro) || E_DO_CURSOR.has(nome.valor)) continue;
        const grupo = grupo_de(objeto.token.inicio);
        const do_cursor = grupo === undefined ? undefined : sqls.get(grupo);
        if (!do_cursor) continue;
        const valem = sqls_que_valem(arvore, do_cursor, membro.inicio);
        const colunas = valem.map(ler);
        if (!colunas.length || !colunas.every((c): c is string[] => c !== undefined)) continue;
        const todas = colunas.flat();
        if (!todas.some((c) => c.toLowerCase() === nome.valor))
            de_fora.push({ membro, coluna: nome, colunas: todas, select: valem[0] });
    }
    return de_fora;
}

/* As ocorrências da mesma variável, pela regra de escopo do F12, e as declarações dela */
function achar_variavel(arvore: Arvore, raiz: Token): { iguais: Set<number>; declaradas: Variavel[] } {
    const ocorrencias = listar_ocorrencias(arvore).filter((o) => o.especie === "variavel" && o.valor === raiz.valor);
    const com_definir = ocorrencias.filter((o) => o.papel !== "uso");
    const esta = ocorrencias.find((o) => o.inicio === raiz.inicio);
    if (!esta) return { iguais: new Set(), declaradas: [] };
    const dono = onde_foi_declarada(esta, com_definir);
    const iguais = ocorrencias.filter((o) => onde_foi_declarada(o, com_definir) === dono);
    return {
        iguais: new Set(iguais.map((o) => o.inicio)),
        declaradas: iguais.flatMap(({ declarada }) => (declarada?.tipo === "variavel" ? [declarada] : [])),
    };
}

function contem({ inicio, fim }: Trecho, pos: number): boolean {
    return inicio <= pos && pos < fim;
}

/* Os membros que o tipo da variável dá. Sem o "Definir", que pode estar em outro arquivo, vale o jeito como
 * ela é usada. "completos" diz se não pode haver outros. */
function membros_do_tipo(
    texto: string,
    arvore: Arvore,
    raiz: Token,
    declaradas: Variavel[],
    { sqls, campos }: { sqls: CursorSql[]; campos: Chamada[] }
): { membros: MembroDoObjeto[]; completos: boolean } {
    const e_do_tipo = (tipo: string) => declaradas.some((d) => d.tipo_variavel === tipo);

    if (sqls.length || e_do_tipo("cursor")) {
        const lidos = sqls_que_valem(arvore, sqls, raiz.inicio).map((c) => ler_colunas(texto, c));
        return {
            membros: [...DO_CURSOR, ...lidos.flatMap((l) => l.colunas)],
            completos: lidos.length > 0 && lidos.every((l) => l.completa),
        };
    }

    if (campos.length || e_do_tipo("lista")) {
        const criados = campos.map(({ argumentos: [nome, tipo] }) => {
            if (nome?.tipo !== "literal" || nome.token.tipo !== "texto") return undefined;
            const detalhe = tipo?.tipo === "nome" && tipo.token.tipo === "reservada" ? reservada_legivel(tipo.token.valor) : "";
            return criar_campo(conteudo_do_texto(nome.token).trim(), detalhe);
        });
        const conhecidos = criados.filter((c): c is MembroDoObjeto => c !== undefined);
        return {
            membros: [...DA_LISTA, ...conhecidos],
            completos: conhecidos.length > 0 && conhecidos.length === criados.length,
        };
    }

    const membros = declaradas.flatMap((d) =>
        (d.campos?.variaveis ?? []).flatMap((campo) => {
            if (!campo.nome) return [];
            const { nome, tipo } = ler_parametro(campo);
            return [criar_campo(nome, tipo + dimensoes_legiveis(texto, campo))];
        })
    );
    return { membros, completos: membros.length > 0 };
}

function criar_campo(nome: string, tipo: string): MembroDoObjeto {
    return { tipo: "campo", nome, detalhe: tipo, origem: `${tipo} ${nome}`.trim() };
}

function ler_colunas(texto: string, { sql }: CursorSql): { colunas: MembroDoObjeto[]; completa: boolean } {
    const { colunas, completa } = ler_select(texto, sql);
    const tabelas = tabelas_do_from(texto_do_sql(sql)).join(", ");
    return {
        completa,
        colunas: colunas.flatMap(({ nome, expressao }) => {
            if (!nome) return [];
            const detalhe = expressao === nome ? tabelas : expressao;
            const origem = `SELECT ${expressao}` + (tabelas && ` FROM ${tabelas}`);
            return [{ tipo: "campo" as const, nome, detalhe, origem }];
        }),
    };
}

interface Caminhos {
    funcoes: Trecho[];
    /* Os trechos que podem não ser executados */
    ramos: (Trecho & { senao?: Trecho })[];
}

/* Quem confere todas as colunas do fonte pergunta muitas vezes pela mesma árvore */
const CAMINHOS = new WeakMap<Arvore, Caminhos>();

function ler_caminhos(arvore: Arvore): Caminhos {
    const lidos = CAMINHOS.get(arvore);
    if (lidos) return lidos;
    const caminhos: Caminhos = { funcoes: [], ramos: [] };
    const { funcoes, ramos } = caminhos;
    percorrer(arvore.programa, (e) => {
        if (!e_no(e)) return;
        if (e.tipo === "funcao") funcoes.push(e);
        else if (e.tipo === "se" && e.corpo) ramos.push({ inicio: e.corpo.inicio, fim: e.corpo.fim, senao: e.senao });
        else if (e.tipo === "senao" || e.tipo === "enquanto" || e.tipo === "para") ramos.push(e);
    });
    CAMINHOS.set(arvore, caminhos);
    return caminhos;
}

/* Os SQLs que o cursor pode ter na posição: o último acima e, enquanto ele estiver num trecho que pode não
 * ter sido executado (um "Se" que já acabou), também os anteriores. Se nenhum for certo, o SQL pode vir de
 * outra função. */
function sqls_que_valem(arvore: Arvore, sqls: CursorSql[], pos: number): CursorSql[] {
    if (sqls.length < 2) return sqls;
    const { funcoes, ramos } = ler_caminhos(arvore);

    const funcao_em = (lugar: number) => funcoes.find((f) => contem(f, lugar));
    const na_funcao = sqls.filter((sql) => funcao_em(sql.inicio) === funcao_em(pos));
    const valem: CursorSql[] = [];
    for (const sql of na_funcao.filter((s) => s.inicio < pos).reverse()) {
        const so_dele = ramos.filter((r) => contem(r, sql.inicio) && !contem(r, pos));
        // * No "Senao", o SQL do "Se" não foi executado
        if (so_dele.some((r) => r.senao && contem(r.senao, pos))) continue;
        valem.push(sql);
        if (!so_dele.length) return valem;
    }
    const possiveis = [...valem, ...sqls.filter((sql) => !na_funcao.includes(sql))];
    return possiveis.length ? possiveis : sqls;
}
