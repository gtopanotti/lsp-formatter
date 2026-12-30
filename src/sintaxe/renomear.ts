import { analisar } from "./analisar";
import { Arvore, No, e_no, percorrer } from "./arvore";
import { BindEspecial, classificar_binds } from "./binds_do_sql";
import { achar_nativa } from "./nativas";
import { Ocorrencia, Trecho, listar_ocorrencias, onde_foi_declarada } from "./ocorrencias";
import { localizar } from "./posicao";
import { RESERVADAS, ler_tokens } from "./tokens";

/* Por que não dá para renomear, para mostrar a quem pediu */
export interface Recusa {
    recusa: string;
}

export interface Alvo {
    /* O nome sob o cursor */
    origem: Trecho;
    nome: string;
    especie: Ocorrencia["especie"];
    /* Todos os lugares que mudam, com a origem, na ordem do texto */
    ocorrencias: Ocorrencia[];
}

export interface Renomeacao extends Alvo {
    novo: string;
    /* O fonte já com o nome novo */
    texto: string;
}

/* Usadas pela linguagem, mesmo não sendo reservadas no tokenizer: "Alfa End aRet", 'Inserir "x.lsp"', o
 * ":BLOB(aX)" do SQL e o primeiro argumento do Mensagem */
const TAMBEM_RESERVADAS = new Set(["end", "and", "or", "blob", "inserir", "erro", "retorna", "refaz"]);

/* As que o ERP fornece mesmo com "Definir" no arquivo: do identificador (VSCodEmp), do layout (FinPeCodFor) e campo
 * de tela (E140NFV_CodEmp, USU_TCab_USU_Num). É mais estreita que a VARIAVEL_DO_ERP dos avisos, porque aqui o engano
 * impede de renomear: a grafia separa "VSCodEmp" de "vSitTit" (v + SitTit) e "FinCodEmp" de "Final". */
const DO_ERP = /^(?:[Vv](?:[Ss][A-Z]|s[a-z])|[Ff][Ii][Nn][A-Z]|[Uu][Ss][Uu]_|[A-Za-z]\d{3}[A-Za-z]{3}_)/;

/* As que o ERP fornece em qualquer regra, sem "Definir" */
const VARIAVEIS_DO_SISTEMA = new Set(
    (
        "ambweb anosis anos2p codemp codfil codusu datatu datsis dbnomeusuario dbtipo diasis empatu empresa " +
        "extsis filatu filial gercodusu gernommod horsis messis modsisexc nomusu numpag usuatu"
    ).split(" ")
);

const TAMANHO_MAXIMO = 100;

/* O que muda ao renomear o nome que está no offset, ou por que ele não pode ser renomeado */
export function achar_alvo(texto: string, offset: number): Alvo | Recusa {
    return escolher_alvo(ler(texto), offset);
}

/* O fonte com o nome novo. Só sai se a leitura do resultado disser que cada nome continua sendo o mesmo que
 * era: nenhum outro passou a se misturar com o renomeado, nem ele com outro. */
export function renomear(texto: string, offset: number, digitado: string): Renomeacao | Recusa {
    const fonte = ler(texto);
    const alvo = escolher_alvo(fonte, offset);
    if ("recusa" in alvo) return alvo;

    const novo = digitado.trim();
    const recusa = conferir_nome(fonte, alvo, novo);
    if (recusa) return { recusa };

    const partes: string[] = [];
    let pos = 0;
    for (const { inicio, fim } of alvo.ocorrencias) {
        partes.push(texto.slice(pos, inicio), novo);
        pos = fim;
    }
    const resultado = partes.join("") + texto.slice(pos);
    if (novo.toLowerCase() !== alvo.nome.toLowerCase() && !mesmos_nomes(fonte, ler(resultado))) {
        const outra = fonte.ocorrencias.find((o) => o.valor === novo.toLowerCase());
        const onde = outra ? ` (linha ${linha(texto, outra)})` : "";
        return { recusa: `"${novo}" já é usado neste arquivo${onde} e se misturaria com "${alvo.nome}"` };
    }
    return { ...alvo, novo, texto: resultado };
}

interface Fonte {
    texto: string;
    arvore: Arvore;
    /* Sem o ":nome" que não é a variável */
    ocorrencias: Ocorrencia[];
    /* Para cada ocorrência, a posição da primeira do mesmo nome: a mesma função, variável ou rótulo */
    grupos: number[];
    /* O ":nome" que ficou de fora ("parametro", "fora_do_sql") ou em dúvida ("incerto"), pelo offset */
    especiais: Map<number, BindEspecial>;
    todas: Ocorrencia[];
}

function ler(texto: string): Fonte {
    const arvore = analisar(texto);
    const todas = listar_ocorrencias(arvore);
    const especiais = classificar_binds(texto, arvore, todas);
    const ocorrencias = todas.filter((o) => (especiais.get(o.inicio) ?? "incerto") === "incerto");
    return { texto, arvore, ocorrencias, grupos: agrupar(ocorrencias), especiais, todas };
}

function agrupar(ocorrencias: Ocorrencia[]): number[] {
    const por_nome = new Map<string, { declaradas: Ocorrencia[]; primeiras: Map<No | undefined, number> }>();
    const chave = (o: Ocorrencia) => o.especie + " " + o.valor;
    for (const o of ocorrencias) {
        let nome = por_nome.get(chave(o));
        if (!nome) por_nome.set(chave(o), (nome = { declaradas: [], primeiras: new Map() }));
        if (o.papel !== "uso") nome.declaradas.push(o);
    }
    return ocorrencias.map((o, i) => {
        const { declaradas, primeiras } = por_nome.get(chave(o))!;
        const dono = onde_foi_declarada(o, declaradas);
        if (!primeiras.has(dono)) primeiras.set(dono, i);
        return primeiras.get(dono)!;
    });
}

/* Se os dois fontes têm os mesmos nomes nos mesmos lugares, a menos da grafia */
function mesmos_nomes(antes: Fonte, depois: Fonte): boolean {
    if (depois.arvore.erros.length || antes.ocorrencias.length !== depois.ocorrencias.length) return false;
    return antes.ocorrencias.every((o, i) => {
        const d = depois.ocorrencias[i];
        return (
            o.especie === d.especie &&
            o.papel === d.papel &&
            antes.grupos[i] === depois.grupos[i] &&
            antes.especiais.get(o.inicio) === depois.especiais.get(d.inicio)
        );
    });
}

function escolher_alvo(fonte: Fonte, offset: number): Alvo | Recusa {
    const { texto, arvore, ocorrencias, especiais, todas } = fonte;
    const origem = todas.find((o) => o.inicio <= offset && offset <= o.fim);
    if (!origem) return { recusa: explicar_o_que_ha(texto, arvore, offset) };

    const { especie } = origem;
    const nome = texto.slice(origem.inicio, origem.fim);
    const especial = especiais.get(origem.inicio);
    if (especial === "parametro")
        return {
            recusa:
                `":${nome}" é parâmetro do SQL_DefinirComando, ligado pelo texto "${nome}" do SQL_Definir..., ` +
                "e não a variável: troque os dois à mão",
        };
    if (especial === "fora_do_sql") return { recusa: `":${nome}" está num texto que não é SQL` };

    const [erro] = arvore.erros;
    if (erro)
        return {
            recusa:
                `Corrija antes o erro de sintaxe da linha ${linha(texto, erro)} (${erro.mensagem}): ` +
                `com ele, algum lugar em que "${nome}" aparece pode ficar de fora`,
        };

    const escolhidas = com_a_declaracao_da_funcao(fonte, ocorrencias.indexOf(origem));
    const recusa = conferir_alvo(texto, escolhidas, origem);
    if (recusa) return { recusa };

    const duvida = escolhidas.find((o) => especiais.get(o.inicio) === "incerto");
    if (duvida)
        return {
            recusa:
                `Não dá para saber se o ":${nome}" do texto da linha ${linha(texto, duvida)} é a variável: ` +
                "o texto vai para outro arquivo, para outra função ou para mais de um SQL",
        };
    return { origem: { inicio: origem.inicio, fim: origem.fim }, nome, especie, ocorrencias: escolhidas };
}

/* As ocorrências do mesmo nome. O parâmetro aparece também no "Definir Funcao", que é outro escopo: nas regras
 * reais os dois têm sempre o mesmo nome, e continuam assim. */
function com_a_declaracao_da_funcao({ ocorrencias, grupos }: Fonte, origem: number): Ocorrencia[] {
    const iguais = ocorrencias.filter((_, i) => grupos[i] === grupos[origem]);
    const funcao = iguais.map(funcao_do_parametro).find((f) => f !== undefined);
    if (funcao === undefined) return iguais;

    const { valor } = ocorrencias[origem];
    const juntos = new Set(
        grupos.filter((_, i) => ocorrencias[i].valor === valor && funcao_do_parametro(ocorrencias[i]) === funcao)
    );
    return ocorrencias.filter((_, i) => juntos.has(grupos[i]));
}

/* O nome da função de que a ocorrência declara um parâmetro */
function funcao_do_parametro({ papel, escopo }: Ocorrencia): string | undefined {
    if (papel !== "parametro") return undefined;
    if (escopo?.tipo === "funcao") return escopo.assinatura.nome?.valor;
    return escopo?.tipo === "definir" ? escopo.funcao?.nome?.valor : undefined;
}

function conferir_alvo(texto: string, escolhidas: Ocorrencia[], origem: Ocorrencia): string | undefined {
    const { especie, valor } = origem;
    const escrito = ({ inicio, fim }: Trecho) => texto.slice(inicio, fim);
    const nome = escrito(origem);
    const tem = (papel: Ocorrencia["papel"]) => escolhidas.some((o) => o.papel === papel);
    if (especie === "funcao") {
        if (tem("implementacao")) return undefined;
        if (tem("declaracao"))
            return `O corpo da função "${nome}" está em outro arquivo: aqui só há o "Definir Funcao"`;
        return achar_nativa(valor)
            ? `"${nome}" é função nativa do ERP`
            : `A função "${nome}" não está neste arquivo`;
    }
    if (especie === "rotulo") return tem("declaracao") ? undefined : `Não há o rótulo "${nome}:" neste arquivo`;

    if (tem("parametro"))
        return escolhidas.some((o) => o.escopo?.tipo === "funcao")
            ? undefined
            : "O corpo desta função está em outro arquivo, e o parâmetro tem de ser renomeado lá também";
    if (!tem("declaracao"))
        return `"${nome}" não tem "Definir" neste arquivo: pode vir do ERP, da tela ou de outro arquivo`;
    if (escolhidas.some((o) => do_erp(escrito(o))))
        return `"${nome}" é variável do ERP, mesmo com o "Definir": com outro nome, perderia o valor`;
    return undefined;
}

/* O nome como está escrito */
function do_erp(nome: string): boolean {
    return DO_ERP.test(nome) || VARIAVEIS_DO_SISTEMA.has(nome.toLowerCase());
}

function conferir_nome({ texto, ocorrencias }: Fonte, alvo: Alvo, novo: string): string | undefined {
    const valor = novo.toLowerCase();
    if (valor === alvo.nome.toLowerCase()) return undefined;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(novo))
        return `"${novo}" não serve como nome: use letras sem acento, números e "_", começando por letra`;
    if (novo.length > TAMANHO_MAXIMO) return `O nome pode ter no máximo ${TAMANHO_MAXIMO} caracteres`;
    if (RESERVADAS.has(valor) || TAMBEM_RESERVADAS.has(valor)) return `"${novo}" é palavra reservada da LSP`;
    if (achar_nativa(valor)) return `"${novo}" é o nome de uma função nativa do ERP`;
    if (alvo.especie === "variavel" && do_erp(novo)) return `"${novo}" é nome de variável do ERP`;

    const outra = ocorrencias.find((o) => o.valor === valor && o.especie !== alvo.especie);
    if (!outra) return undefined;
    const especies = { funcao: "uma função", variavel: "uma variável", rotulo: "um rótulo" };
    return `"${novo}" já é o nome de ${especies[outra.especie]} neste arquivo (linha ${linha(texto, outra)})`;
}

/* Fora de um nome que dá para renomear, o que há no lugar */
function explicar_o_que_ha(texto: string, arvore: Arvore, offset: number): string {
    const generica = "Ponha o cursor no nome de uma variável, de um cursor, de uma função ou de um rótulo";
    const tokens = ler_tokens(texto);
    const { indice, lugar } = localizar(tokens, offset);
    if (lugar === "texto") return 'Dentro de um texto, só dá para renomear a variável do SQL, como em ":nCodEmp"';
    const tok = tokens[indice];
    if (lugar === "comentario" || offset < tok.inicio || (tok.tipo !== "nome" && tok.tipo !== "reservada"))
        return generica;

    let pai: No | undefined;
    let e_campo = false;
    percorrer(arvore.programa, (e) => {
        if (e.fim < tok.fim || e.inicio > tok.inicio) return false;
        if (!e_no(e)) return;
        pai = e;
        if (e.tipo === "campos") e_campo = true;
    });
    if (pai?.tipo === "membro") return `"${tok.texto}" é coluna, campo ou método: só dá para renomear o que vem antes do ponto`;
    if (tok.tipo === "reservada") return `"${tok.texto}" é palavra reservada da LSP`;
    if (pai?.tipo === "variavel" && e_campo) return `"${tok.texto}" é campo de uma tabela: só dá para renomear a tabela`;
    return generica;
}

function linha(texto: string, { inicio }: Trecho): number {
    return texto.slice(0, inicio).split("\n").length;
}
