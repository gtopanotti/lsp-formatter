import * as vscode from "vscode";
import { e_lsp } from "../arquivos";
import { escrever_assinatura } from "../sintaxe/funcoes";
import { Nativa } from "../sintaxe/nativas";
import { Sugestao, listar_palavras, listar_sugestoes } from "../sintaxe/sugestoes";
import { observacoes } from "./documentacao";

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

/* Para o que casa igualmente bem com o que foi digitado: variáveis, funções, nativas e o resto */
const ORDEM: Partial<Record<Sugestao["tipo"], string>> = { funcao: "2", reservada: "4", palavra: "5" };
const ORDEM_DAS_NATIVAS = "3";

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

class ItemDeNativa extends vscode.CompletionItem {
    constructor(readonly nativa: Nativa) {
        super(nativa.nome, vscode.CompletionItemKind.Function);
        this.sortText = ORDEM_DAS_NATIVAS;
    }
}

/* Autocomplete das nativas e dos nomes do arquivo. No SQL, só depois do ":", com as variáveis; depois do "."
 * de um cursor, de uma lista, de uma tabela ou de um serviço, os membros dele. */
export class LSPCompletionItemProvider implements vscode.CompletionItemProvider {
    private readonly nativas = new Map<Nativa, ItemDeNativa>();
    /* As palavras dos outros documentos, enquanto eles não mudam */
    private readonly palavras = new WeakMap<vscode.TextDocument, { versao: number; lista: Set<string> }>();

    provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.CompletionList | undefined {
        const { palavras_do_texto, de_fora } = this.outras_palavras(document);
        const sugestoes = listar_sugestoes(document.getText(), document.offsetAt(position), de_fora);
        if (!sugestoes) return undefined;

        const tem_parenteses = /^\s*\(/.test(document.lineAt(position).text.slice(position.character).replace(/^\w+/, ""));
        const itens = sugestoes.itens
            .filter((s) => palavras_do_texto || s.tipo !== "palavra")
            .map((s, i) => {
                if (s.tipo === "metodo" || s.tipo === "propriedade" || s.tipo === "campo")
                    return item_de_membro(s, i, tem_parenteses);
                const e_funcao = s.tipo === "funcao";
                const item = new vscode.CompletionItem(
                    e_funcao ? s.nome : { label: s.nome, description: s.detalhe },
                    TIPOS[s.tipo]
                );
                if (e_funcao) item.detail = s.detalhe;
                item.sortText = ORDEM[s.tipo] ?? "1";
                return item;
            });
        return new vscode.CompletionList(
            [...itens, ...sugestoes.nativas.map((n) => this.item_da_nativa(n))],
            sugestoes.incompletas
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
