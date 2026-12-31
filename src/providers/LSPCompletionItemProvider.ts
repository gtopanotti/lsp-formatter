import * as vscode from "vscode";
import { e_lsp } from "../arquivos";
import { FuncoesDasPastas } from "../funcoes_das_pastas";
import { FuncaoConhecida, escrever_assinatura } from "../sintaxe/funcoes";
import { nivel_a_mais } from "../sintaxe/margem";
import { Nativa } from "../sintaxe/nativas";
import { Indentacao, Snippet, expandir_snippet, montar_snippet } from "../sintaxe/snippets";
import { Sugestao, listar_palavras, listar_sugestoes } from "../sintaxe/sugestoes";
import { TIPOS_DE_VARIAVEL } from "../sintaxe/tokens";
import { bloco_de_codigo, observacoes } from "./documentacao";

const TIPOS: Record<Sugestao["tipo"], vscode.CompletionItemKind> = {
    funcao: vscode.CompletionItemKind.Function,
    variavel: vscode.CompletionItemKind.Variable,
    constante: vscode.CompletionItemKind.Constant,
    cursor: vscode.CompletionItemKind.Struct,
    lista: vscode.CompletionItemKind.Struct,
    servico: vscode.CompletionItemKind.Interface,
    rotulo: vscode.CompletionItemKind.Reference,
    metodo: vscode.CompletionItemKind.Method,
    propriedade: vscode.CompletionItemKind.Property,
    campo: vscode.CompletionItemKind.Field,
    reservada: vscode.CompletionItemKind.Keyword,
    palavra: vscode.CompletionItemKind.Text,
};

/* Para o que casa igualmente bem com o que foi digitado: variáveis, funções, comandos ("Definir" antes de
 * "DefinirCategoriaPedidoWms"), nativas e o resto. O tipo de variável vem depois das nativas: onde há sugestão ele
 * quase nunca cabe, e "alf" é o começo de "AlfaParaInt". */
const ORDEM: Partial<Record<Sugestao["tipo"], string>> = { funcao: "2", reservada: "3", palavra: "5" };
/* A de outro arquivo, logo depois das deste */
const ORDEM_DAS_DE_FORA = "2z";
const ORDEM_DAS_NATIVAS = "4";
const ORDEM_DOS_TIPOS = "4z";
/* Por último: quem digita "func" e aperta Enter quer a palavra "Funcao" */
const ORDEM_DOS_SNIPPETS = "6";

const e_tipo = ({ tipo, nome }: Sugestao) => tipo === "reservada" && TIPOS_DE_VARIAVEL.has(nome.toLowerCase());

/* Os membros já vêm na ordem em que devem aparecer. O método sem parâmetros entra com o "()". */
function item_de_membro({ tipo, nome, detalhe }: Sugestao, ordem: number, tem_parenteses: boolean) {
    const item = new vscode.CompletionItem(
        tipo === "metodo" ? { label: nome, detail: detalhe } : { label: nome, description: detalhe },
        TIPOS[tipo]
    );
    item.sortText = String(ordem).padStart(5, "0");
    if (tipo === "metodo" && detalhe === "()" && !tem_parenteses) item.insertText = nome + "()";
    return item;
}

function item_de_fora(funcao: FuncaoConhecida, assinatura: string) {
    const item = new vscode.CompletionItem(
        { label: funcao.nome, description: funcao.arquivo },
        vscode.CompletionItemKind.Function
    );
    item.detail = assinatura;
    item.sortText = ORDEM_DAS_DE_FORA;
    if (funcao.contrato) item.documentation = bloco_de_codigo(funcao.contrato);
    return item;
}

class ItemDeNativa extends vscode.CompletionItem {
    constructor(readonly nativa: Nativa) {
        super(nativa.nome, vscode.CompletionItemKind.Function);
        this.sortText = ORDEM_DAS_NATIVAS;
    }
}

function item_de_snippet(snippet: Snippet, indentacao: Indentacao) {
    const item = new vscode.CompletionItem(snippet.rotulo, vscode.CompletionItemKind.Snippet);
    const montado = montar_snippet(snippet, indentacao);
    item.insertText = new vscode.SnippetString(montado);
    // * Já vem indentado. O VS Code trocaria por tabulações os espaços que alinham o SQL.
    item.keepWhitespace = true;
    item.filterText = snippet.nome;
    item.sortText = ORDEM_DOS_SNIPPETS;
    item.documentation = new vscode.MarkdownString(
        snippet.falta_definir && `Precisa de \`Definir Alfa ${snippet.falta_definir};\` no começo da regra.`
    ).appendCodeblock(expandir_snippet(montado).replace(/ +\\$/gm, " \\"), "lsp");
    return item;
}

/* A indentação da linha em que se digita. Um nível a mais segue o que já está nela e, sem nada, o editor. */
function ler_indentacao(document: vscode.TextDocument, position: vscode.Position): Indentacao {
    const [margem] = /^[ \t]*/.exec(document.lineAt(position).text.slice(0, position.character))!;
    const opcoes = vscode.window.visibleTextEditors.find((e) => e.document === document)?.options;
    const tamanho_tab = Number(opcoes?.tabSize) || 4;
    const com_espacos = " ".repeat(tamanho_tab);
    const do_editor = opcoes?.insertSpaces === false ? "\t" : com_espacos;
    return { margem, nivel: margem ? nivel_a_mais(margem, tamanho_tab) : do_editor, tamanho_tab };
}

/* Autocomplete das nativas, dos nomes do arquivo e das funções das pastas próximas. No SQL, só depois do ":", com as variáveis; depois do "."
 * de um cursor, de uma lista, de uma tabela ou de um serviço, os membros dele. Os snippets vêm daqui, e não do
 * "contributes.snippets", que os mostraria também em comentário, em texto e depois do ".". */
export class LSPCompletionItemProvider implements vscode.CompletionItemProvider {
    private readonly nativas = new Map<Nativa, ItemDeNativa>();
    /* As palavras dos outros documentos, enquanto eles não mudam */
    private readonly palavras = new WeakMap<vscode.TextDocument, { versao: number; lista: Set<string> }>();

    constructor(private readonly funcoes: FuncoesDasPastas) {}

    async provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        token?: vscode.CancellationToken
    ): Promise<vscode.CompletionList | undefined> {
        // * Antes de esperar pelas pastas: enquanto isso, o documento pode mudar
        const texto = document.getText();
        const offset = document.offsetAt(position);
        const tem_parenteses = /^\s*\(/.test(document.lineAt(position).text.slice(position.character).replace(/^\w+/, ""));
        const indentacao = ler_indentacao(document, position);
        const { palavras_do_texto, de_fora } = this.outras_palavras(document);

        const funcoes = await this.funcoes.listar(document);
        if (token?.isCancellationRequested) return undefined;
        const sugestoes = listar_sugestoes(texto, offset, de_fora, funcoes);
        if (!sugestoes) return undefined;

        const itens = sugestoes.itens
            .filter((s) => palavras_do_texto || s.tipo !== "palavra")
            .map((s, i) => {
                if (s.tipo === "metodo" || s.tipo === "propriedade" || s.tipo === "campo")
                    return item_de_membro(s, i, tem_parenteses);
                if (s.de_fora) return item_de_fora(s.de_fora, s.detalhe);
                const e_funcao = s.tipo === "funcao";
                const item = new vscode.CompletionItem(
                    e_funcao ? s.nome : { label: s.nome, description: s.detalhe },
                    TIPOS[s.tipo]
                );
                if (e_funcao) item.detail = s.detalhe;
                item.sortText = e_tipo(s) ? ORDEM_DOS_TIPOS : ORDEM[s.tipo] ?? "1";
                return item;
            });
        const snippets = sugestoes.snippets.map((s) => item_de_snippet(s, indentacao));
        return new vscode.CompletionList(
            [...itens, ...sugestoes.nativas.map((n) => this.item_da_nativa(n)), ...snippets],
            sugestoes.incompletas || !funcoes
        );
    }

    /* Só do item em que o usuário está: são mais de mil nativas */
    resolveCompletionItem(item: vscode.CompletionItem): vscode.CompletionItem {
        if (item instanceof ItemDeNativa) {
            const { nativa } = item;
            item.detail = escrever_assinatura(nativa).texto;
            item.documentation = new vscode.MarkdownString(observacoes({ ...nativa, nativa: true }).join("\n\n"));
        }
        return item;
    }

    private item_da_nativa(nativa: Nativa): ItemDeNativa {
        const item = this.nativas.get(nativa) ?? new ItemDeNativa(nativa);
        this.nativas.set(nativa, item);
        return item;
    }

    /* Com sugestões nossas, o VS Code deixa de mostrar as palavras do texto que ele mostraria sozinho. Para
     * não perdê-las, elas entram na nossa lista, sem repetir e conforme a configuração do usuário. */
    private outras_palavras(document: vscode.TextDocument): { palavras_do_texto: boolean; de_fora: Set<string> } {
        const de_fora = new Set<string>();
        const configurado = vscode.workspace.getConfiguration("editor", document).get("wordBasedSuggestions");
        // * Era true ou false até o VS Code 1.85
        if (configurado === "off" || configurado === false) return { palavras_do_texto: false, de_fora };
        if (configurado === "currentDocument") return { palavras_do_texto: true, de_fora };
        for (const outro of vscode.workspace.textDocuments) {
            if (outro === document) continue;
            if (!e_lsp(outro) && configurado !== "allDocuments") continue;
            for (const p of this.palavras_de(outro)) de_fora.add(p);
        }
        return { palavras_do_texto: true, de_fora };
    }

    private palavras_de(document: vscode.TextDocument): Set<string> {
        const lidas = this.palavras.get(document);
        if (lidas?.versao === document.version) return lidas.lista;
        const lista = listar_palavras(document.getText());
        this.palavras.set(document, { versao: document.version, lista });
        return lista;
    }
}
