import * as vscode from "vscode";
import { BuscaDoCorpo } from "../busca_do_corpo";
import { analisar } from "../sintaxe/analisar";
import { achar_definicao } from "../sintaxe/definicao";
import { Ocorrencia, achar_ocorrencias } from "../sintaxe/ocorrencias";
import { conversor_de_faixas } from "./faixas";

/* Shift+F12 e "Localizar Todas as Referências": no próprio arquivo, com o ":variavel" do SQL, e, se for uma função, nos
 * outros em que o F12 leva ao mesmo corpo. */
export class LSPReferenceProvider implements vscode.ReferenceProvider {
    constructor(private readonly busca: BuscaDoCorpo) {}

    async provideReferences(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.ReferenceContext,
        token: vscode.CancellationToken
    ): Promise<vscode.Location[]> {
        const texto = document.getText();
        const arvore = analisar(texto);
        const offset = document.offsetAt(position);
        const achadas = achar_ocorrencias(arvore, offset);
        if (!achadas) return [];

        const lugares = (uri: vscode.Uri, texto: string, ocorrencias: Ocorrencia[]) => {
            const faixa = conversor_de_faixas(texto);
            return ocorrencias
                .filter((o) => context.includeDeclaration || o.papel === "uso")
                .map((o) => new vscode.Location(uri, faixa(o)));
        };
        const daqui = lugares(document.uri, texto, achadas.todas);
        const { especie, valor } = achadas.origem;
        if (especie !== "funcao") return daqui;

        const implementada = achadas.todas.some((o) => o.papel === "implementacao");
        const de_fora = implementada ? undefined : achar_definicao(arvore, offset)?.sem_corpo;
        const corpos = implementada
            ? [document.uri]
            : de_fora !== undefined
            ? (await this.busca.achar(document, de_fora, token)).map(({ uri }) => uri)
            : [];
        const ligados = await this.busca.listar_ligados(document, valor, corpos, token);
        return [...daqui, ...ligados.flatMap(({ arquivo, ocorrencias }) => lugares(arquivo.uri, arquivo.texto, ocorrencias))];
    }
}
