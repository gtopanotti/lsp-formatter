import * as vscode from "vscode";
import { ArquivoComCorpo, BuscaDoCorpo } from "../busca_do_corpo";
import { analisar } from "../sintaxe/analisar";
import { achar_definicao } from "../sintaxe/definicao";
import { conversor_de_faixas } from "./faixas";

/* Ctrl+clique, F12 e Alt+F12 em função, variável, cursor ou rótulo do próprio arquivo e em função implementada em
 * outro. O VS Code consulta também ao passar o mouse com o Ctrl apertado. */
export class LSPDefinitionProvider implements vscode.DefinitionProvider {
    constructor(private readonly busca: BuscaDoCorpo) {}

    async provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): Promise<vscode.DefinitionLink[]> {
        const texto = document.getText();
        const definicao = achar_definicao(analisar(texto), document.offsetAt(position));
        if (!definicao) return [];

        const { origem, destinos, sem_corpo } = definicao;
        const daqui: ArquivoComCorpo = { uri: document.uri, texto, destinos };
        const de_fora = sem_corpo === undefined ? [] : await this.busca.achar(document, sem_corpo, token);
        const originSelectionRange = conversor_de_faixas(texto)(origem);
        // * Sem o corpo em nenhuma pasta, sobra o "Definir Funcao" deste arquivo, se houver
        return (de_fora.length ? de_fora : [daqui]).flatMap((arquivo) => {
            const faixa = conversor_de_faixas(arquivo.texto);
            return arquivo.destinos.map(({ trecho, nome }) => ({
                originSelectionRange,
                targetUri: arquivo.uri,
                targetRange: faixa(trecho),
                targetSelectionRange: faixa(nome),
            }));
        });
    }
}
