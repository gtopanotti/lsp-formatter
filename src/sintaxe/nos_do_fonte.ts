import {
    Arvore,
    Atribuicao,
    Binaria,
    Chamada,
    CursorSql,
    Expressao,
    Incremento,
    Membro,
    e_no,
    percorrer,
} from "./arvore";

/* Os nós que os avisos consultam, na ordem do texto, colhidos numa passada só pela árvore */
export interface NosDoFonte {
    atribuicoes: Atribuicao[];
    incrementos: Incremento[];
    binarias: Binaria[];
    membros: Membro[];
    chamadas: Chamada[];
    cursores: CursorSql[];
    /* O SQL dos cursores, do ExecSql e do ExecSqlEx, que pode ser montado com "+" ou estar numa variável */
    sqls: Expressao[];
}

export function colher_nos(arvore: Arvore): NosDoFonte {
    const nos: NosDoFonte = {
        atribuicoes: [],
        incrementos: [],
        binarias: [],
        membros: [],
        chamadas: [],
        cursores: [],
        sqls: [],
    };
    percorrer(arvore.programa, (e) => {
        if (!e_no(e)) return;
        switch (e.tipo) {
            case "atribuicao":
                nos.atribuicoes.push(e);
                break;
            case "incremento":
                nos.incrementos.push(e);
                break;
            case "binaria":
                nos.binarias.push(e);
                break;
            case "membro":
                nos.membros.push(e);
                break;
            case "chamada":
                nos.chamadas.push(e);
                if (nome_da_funcao(e) === "execsqlex" && e.argumentos.length) nos.sqls.push(e.argumentos[0]);
                break;
            case "cursor_sql":
                nos.cursores.push(e);
                nos.sqls.push(e.sql);
                break;
            case "execsql":
                if (e.sql) nos.sqls.push(e.sql);
                break;
        }
    });
    return nos;
}

/* Em minúsculas; undefined no método ("Cur_X.AbrirCursor()") */
export function nome_da_funcao({ funcao }: Chamada): string | undefined {
    return funcao.tipo === "nome" ? funcao.token.valor : undefined;
}
