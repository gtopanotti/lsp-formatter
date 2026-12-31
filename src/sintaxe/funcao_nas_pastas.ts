import { analisar } from "./analisar";
import { achar_nativa } from "./nativas";
import { Ocorrencia, listar_ocorrencias } from "./ocorrencias";
import { Recusa, renomear } from "./renomear";

/* Um arquivo LSP e onde ele está */
export interface ArquivoDaPasta {
    /* Como mostrar ao usuário */
    nome: string;
    /* A pasta dele, separada por "/". Se o sistema não diferencia maiúsculas, todas escritas do mesmo jeito. */
    pasta: string;
    texto: string;
}

/* Um arquivo que usa, declara ou implementa a função */
export interface ArquivoLigado<T extends ArquivoDaPasta> {
    arquivo: T;
    /* Os lugares em que ela aparece nele */
    ocorrencias: Ocorrencia[];
    /* Onde está o corpo que vale para ele, pela regra do F12: o próprio arquivo ou os da pasta mais próxima, dele para
     * cima. Mais de um, se a pasta tem mais de um corpo. */
    corpos: T[];
}

/* Os arquivos em que a função aparece. "arquivos" são os da pasta "raiz" e das que estão dentro dela. */
export function ligar_a_funcao<T extends ArquivoDaPasta>(arquivos: T[], raiz: string, nome: string): ArquivoLigado<T>[] {
    const valor = nome.toLowerCase();
    const com_ela = arquivos.flatMap((arquivo) => {
        // * Só os que têm o nome são lidos como código
        if (!arquivo.texto.toLowerCase().includes(valor)) return [];
        const ocorrencias = listar_ocorrencias(analisar(arquivo.texto));
        const dela = ocorrencias.filter((o) => o.especie === "funcao" && o.valor === valor);
        return dela.length ? [{ arquivo, ocorrencias: dela }] : [];
    });

    const por_pasta = new Map<string, T[]>();
    for (const { arquivo, ocorrencias } of com_ela)
        if (tem_corpo(ocorrencias)) por_pasta.set(arquivo.pasta, [...(por_pasta.get(arquivo.pasta) ?? []), arquivo]);
    const achar_corpos = (de: string): T[] => {
        for (let pasta = de; ; pasta = pasta.slice(0, pasta.lastIndexOf("/"))) {
            const corpos = por_pasta.get(pasta);
            if (corpos) return corpos;
            if (pasta.length <= raiz.length) return [];
        }
    };
    // * Com nome de nativa, quem só a chama usa a nativa
    const e_nativa = achar_nativa(valor) !== undefined;
    return com_ela.map(({ arquivo, ocorrencias }) => {
        if (tem_corpo(ocorrencias)) return { arquivo, ocorrencias, corpos: [arquivo] };
        const usa_a_nativa = e_nativa && ocorrencias.every((o) => o.papel === "uso");
        return { arquivo, ocorrencias, corpos: usa_a_nativa ? [] : achar_corpos(arquivo.pasta) };
    });
}

function tem_corpo(ocorrencias: Ocorrencia[]): boolean {
    return ocorrencias.some((o) => o.papel === "implementacao");
}

export interface RenomeacaoNasPastas<T extends ArquivoDaPasta> {
    novo: string;
    /* O que muda em cada arquivo; o do corpo é o primeiro */
    mudam: { arquivo: T; ocorrencias: Ocorrencia[] }[];
    /* Os que usam a função e ficaram como estão, porque há outro corpo na mesma pasta e não dá para saber qual vale */
    em_duvida: { usam: T[]; outros_corpos: T[] };
}

/* Troca o nome da função no arquivo que tem o corpo e em todos os que chegam a ele. Se um deles não puder mudar, nenhum
 * muda: a regra ficaria chamando uma função que não existe. */
export function renomear_nas_pastas<T extends ArquivoDaPasta>(
    arquivos: T[],
    raiz: string,
    corpo: T,
    nome: string,
    digitado: string
): RenomeacaoNasPastas<T> | Recusa {
    const ligados = ligar_a_funcao(arquivos, raiz, nome).filter(({ corpos }) => corpos.includes(corpo));
    const duvidosos = ligados.filter(({ corpos }) => corpos.length > 1);
    const certos = duvidosos.length ? [] : ligados.filter(({ arquivo }) => arquivo !== corpo);
    const do_corpo = ligados.filter(({ arquivo }) => arquivo === corpo);

    const novos = new Map<T, string>();
    for (const { arquivo, ocorrencias } of [...do_corpo, ...certos]) {
        const lida = renomear(arquivo.texto, ocorrencias[0].inicio, digitado, arquivo !== corpo);
        if ("recusa" in lida) return arquivo === corpo ? lida : { recusa: `Em "${arquivo.nome}": ${lida.recusa}` };
        novos.set(arquivo, lida.texto);
    }

    const novo = digitado.trim();
    const mistura = novo.toLowerCase() !== nome.toLowerCase() && achar_mistura(arquivos, raiz, corpo, novo, novos);
    if (mistura) return { recusa: `"${novo}" já é uma função em "${mistura.nome}", e os arquivos da pasta confundiriam as duas` };

    const outros_corpos = new Set(duvidosos.flatMap(({ corpos }) => corpos.filter((outro) => outro !== corpo)));
    return {
        novo,
        mudam: [...do_corpo, ...certos].map(({ arquivo, ocorrencias }) => ({ arquivo, ocorrencias })),
        em_duvida: { usam: duvidosos.map(({ arquivo }) => arquivo), outros_corpos: [...outros_corpos] },
    };
}

/* Um arquivo que já tem uma função com o nome novo e a confundiria com a renomeada: ele a chama e passaria a ir para o
 * outro corpo, ou é o corpo a que um dos que mudaram passaria a ir */
function achar_mistura<T extends ArquivoDaPasta>(
    arquivos: T[],
    raiz: string,
    corpo: T,
    novo: string,
    novos: Map<T, string>
): T | undefined {
    const depois = arquivos.map((arquivo) => ({
        nome: arquivo.nome,
        pasta: arquivo.pasta,
        texto: novos.get(arquivo) ?? arquivo.texto,
        arquivo,
    }));
    for (const { arquivo, corpos } of ligar_a_funcao(depois, raiz, novo)) {
        const outro = corpos.find((c) => c.arquivo !== corpo);
        if (novos.has(arquivo.arquivo)) {
            if (outro) return outro.arquivo;
        } else if (corpos.some((c) => c.arquivo === corpo)) return outro?.arquivo ?? arquivo.arquivo;
    }
    return undefined;
}
