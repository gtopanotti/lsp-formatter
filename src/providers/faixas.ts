import * as vscode from "vscode";
import { Trecho } from "../sintaxe/ocorrencias";
import { contador_de_linhas } from "../sintaxe/posicao";

/* Pelo texto, porque o arquivo pode não estar aberto */
export function conversor_de_faixas(texto: string): (trecho: Trecho) => vscode.Range {
    const onde = contador_de_linhas(texto);
    return ({ inicio, fim }) => {
        const [de, ate] = [onde(inicio), onde(fim)];
        return new vscode.Range(de.linha, de.coluna, ate.linha, ate.coluna);
    };
}
