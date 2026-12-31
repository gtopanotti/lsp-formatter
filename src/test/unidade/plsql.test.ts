import * as assert from "assert";
import { PSQLParser } from "../../parsers/plsql/PSQLParser";

const formatar = (sql: string) => PSQLParser.unparse(new PSQLParser(sql).parse());
const junta = (...linhas: string[]) => linhas.join("\n");

/* A saída esperada, que não muda ao formatar de novo */
function formata(sql: string, ...saida: string[]) {
    assert.strictEqual(formatar(sql), junta(...saida));
    assert.strictEqual(formatar(junta(...saida)), junta(...saida));
}

/* Quem chama deixa o SQL como está quando ele não é lido: basta que dê erro, e não uma saída pela metade */
const nao_le = (sql: string) => assert.throws(() => formatar(sql), sql);

suite("Formatador de SQL: SELECT", () => {
    test("um item por linha, com as palavras-chave em maiúsculas e os nomes como estavam", () => {
        formata(
            "  select Cli.Cod, cli.*, sysdate from CLIENTE Cli, dual\n where Cli.Cod=:nCod  ",
            "SELECT",
            "\tCli.Cod,",
            "\tcli.*,",
            "\tsysdate",
            "FROM",
            "\tCLIENTE Cli,",
            "\tdual",
            "WHERE",
            "\tCli.Cod = :nCod"
        );
        formata("select * from T", "SELECT", "\t*", "FROM", "\tT");
    });

    test("DISTINCT, apelidos e funções de agregação", () => {
        formata(
            "select distinct A as X, count(distinct B) qtd, sum(nvl(C,0)) from DONO.T as T1",
            "SELECT DISTINCT",
            "\tA AS X,",
            "\tcount(DISTINCT B) qtd,",
            "\tsum(nvl(C, 0))",
            "FROM",
            "\tDONO.T AS T1"
        );
    });

    test("condições: um AND ou OR por linha, com o que está entre parênteses um nível adiante", () => {
        formata(
            "select A from T where (B=1 or C<>2) and D like 'x%' and F not in (1,2) and G= -1 and E is not null",
            "SELECT",
            "\tA",
            "FROM",
            "\tT",
            "WHERE",
            "\t(B = 1",
            "\t\tOR C <> 2)",
            "\tAND D LIKE 'x%'",
            "\tAND F NOT IN (1, 2)",
            "\tAND G = -1",
            "\tAND E IS NOT null"
        );
    });

    test("BETWEEN não perde o AND dele", () => {
        formata(
            "select A from T where B between 1 and 2 and C=3",
            "SELECT",
            "\tA",
            "FROM",
            "\tT",
            "WHERE",
            "\tB BETWEEN 1",
            "\tAND 2",
            "\tAND C = 3"
        );
    });

    test("o NOT e o EXISTS não levam o AND ou OR que vem depois", () => {
        const depois = (condicao: string, ...linhas: string[]) =>
            formata("select A from T where " + condicao, ...["SELECT", "\tA", "FROM", "\tT", "WHERE"], ...linhas);
        depois("B is not null and C=1 or D=2", "\tB IS NOT null", "\tAND C = 1", "\tOR D = 2");
        depois("not B=1 and not (C=1 or D=2) and E=3", "\tNOT B = 1", "\tAND NOT (C = 1 OR D = 2)", "\tAND E = 3");
        depois("not B between 1 and 2 and C=3", "\tNOT B BETWEEN 1 AND 2", "\tAND C = 3");
        depois("(B is not null or C=1) and D=2", "\t(B IS NOT null", "\t\tOR C = 1)", "\tAND D = 2");
        depois("B is not null /* b */ and C=1", "\tB IS NOT null /* b */ ", "\tAND C = 1");
        const consulta = ["(", "\t\tSELECT", "\t\t\t1", "\t\tFROM", "\t\t\tU", "\t)"];
        depois(
            "exists (select 1 from U) and not exists (select 1 from U) and C=1",
            ...["\tEXISTS " + consulta[0], ...consulta.slice(1)],
            ...["\tAND NOT EXISTS " + consulta[0], ...consulta.slice(1)],
            "\tAND C = 1"
        );
    });

    test("HAVING, indentado como o WHERE", () => {
        formata(
            "select A from T group by A having count(*)>1 and max(B) is not null and sum(C)>0",
            ...["SELECT", "\tA", "FROM", "\tT", "GROUP BY", "\tA", "HAVING"],
            ...["\tcount(*) > 1", "\tAND max(B) IS NOT null", "\tAND sum(C) > 0"]
        );
    });

    test("subconsulta no IN, no EXISTS e no FROM", () => {
        formata(
            "select A from (select B from U) X where B in (select C from V) and not exists (select 1 from W)",
            "SELECT",
            "\tA",
            "FROM",
            "\t(",
            "\t\tSELECT",
            "\t\t\tB",
            "\t\tFROM",
            "\t\t\tU",
            "\t) X",
            "WHERE",
            "\tB IN (",
            "\t\tSELECT",
            "\t\t\tC",
            "\t\tFROM",
            "\t\t\tV",
            "\t)",
            "\tAND NOT EXISTS (",
            "\t\tSELECT",
            "\t\t\t1",
            "\t\tFROM",
            "\t\t\tW",
            "\t)"
        );
    });

    test("JOIN, com o ON na linha de baixo", () => {
        formata(
            "select A from T inner join U on T.X=U.X and T.Y=U.Y left outer join V on V.X=T.X join W on W.X=T.X",
            "SELECT",
            "\tA",
            "FROM",
            "\tT",
            "\tINNER JOIN U ON",
            "\t\tT.X = U.X",
            "\t\tAND T.Y = U.Y",
            "\tLEFT OUTER JOIN V ON",
            "\t\tV.X = T.X",
            "\tJOIN W ON",
            "\t\tW.X = T.X"
        );
    });

    test("GROUP BY, ORDER BY e FOR UPDATE", () => {
        formata(
            "select A,B from T group by A,B order by A desc nulls last,B asc,3 for update",
            "SELECT",
            "\tA,",
            "\tB",
            "FROM",
            "\tT",
            "GROUP BY",
            "\tA,",
            "\tB",
            "ORDER BY",
            "\tA DESC NULLS LAST,",
            "\tB ASC,",
            "\t3",
            "FOR UPDATE"
        );
    });

    test("UNION e UNION ALL, cada um no seu lugar", () => {
        formata(
            "select A from T union all select B from U union select C from V order by 1",
            ...["SELECT", "\tA", "FROM", "\tT", "UNION ALL "],
            ...["SELECT", "\tB", "FROM", "\tU", "UNION "],
            ...["SELECT", "\tC", "FROM", "\tV", "ORDER BY", "\t1"]
        );
    });

    test("CASE, LISTAGG e contas", () => {
        formata(
            "select case when A=1 then 'x' when A=2 then 'y' else 'z' end N, listagg(A,',') within group (order by A) L, (A+B)*C||'-' from T",
            "SELECT",
            "\tCASE  WHEN A = 1 THEN 'x' WHEN A = 2 THEN 'y' ELSE 'z' END  N,",
            "\tLISTAGG(A, ',') WITHIN GROUP ( ORDER BY A) L,",
            "\t(A + B) * C || '-'",
            "FROM",
            "\tT"
        );
    });

    test("comentário fica onde estava, e __Inserir ganha a sua linha", () => {
        formata(
            "select /* a */ A from T where B = 1 /* b */ and C = 2",
            ...["SELECT", "\t /* a */ A", "FROM", "\tT", "WHERE", "\tB = 1 /* b */ ", "\tAND C = 2"]
        );
        formata(
            "select A from T where B=1 __Inserir(:aFiltro) order by A",
            ...["SELECT", "\tA", "FROM", "\tT", "WHERE", "\tB = 1", "\t__Inserir(:aFiltro)", "ORDER BY", "\tA"]
        );
    });
});

suite("Formatador de SQL: INSERT, UPDATE e DELETE", () => {
    test("INSERT com valores e com SELECT", () => {
        const colunas = ["INSERT INTO T(", "\tA, ", "\tB"];
        formata("insert into T (A,B) values (1,:nX)", ...colunas, ") VALUES (", "\t1, ", "\t:nX", ")");
        formata("insert into T (A,B) select C,D from U", ...colunas, ")", "SELECT", "\tC,", "\tD", "FROM", "\tU");
        formata("insert into T values (1)", "INSERT INTO T VALUES (", "\t1", ")");
    });

    test("UPDATE e DELETE", () => {
        formata(
            "update T set A=1,B=nvl(B,0)+1 where C=2 and D=3",
            ...["UPDATE", "\tT", "SET", "\tA = 1,", "\tB = nvl(B, 0) + 1", "WHERE", "\tC = 2", "\tAND D = 3"]
        );
        formata("delete from T where A=1", "DELETE FROM T", "WHERE", "\tA = 1");
        formata("delete T", "DELETE T");
    });
});

suite("Formatador de SQL: o que ele não lê", () => {
    test("SQL pela metade, em qualquer ponto em que falte algo", () => {
        for (const sql of ["", "select", "select A", "select A from", "select A from T where", "select A from T where (B = 1"]) nao_le(sql);
    });

    test("o que não é um comando de SQL inteiro", () => {
        for (const sql of ["select A from T;", "exec PROC 1", "and A = 1", "select A B C from T", "select A from T $"]) nao_le(sql);
    });

    test("defeito conhecido: SQL certo que ele não lê, e por isso fica sem formatar", () => {
        nao_le("select A from T where B = 1 -- fim");
        nao_le("select case A when 1 then 'x' else 'y' end from T");
        nao_le("select case when A = 1 then 'x' end from T");
        nao_le("select A, count(*) from T group by A having count(*) > 1 order by A");
        nao_le("select listagg(A, ',') within group (order by A desc) from T");
        nao_le("select max(A) over (partition by B) from T");
        nao_le("select A from T, U where T.A = U.A(+)");
        nao_le("select A from T cross join U");
        nao_le("select A from T join U using (X)");
        nao_le("with X as (select 1 from dual) select * from X");
        nao_le("select A from T where B like :aX escape '!'");
        nao_le("select A from T where B=-1");
    });
});

/* Nos quatro primeiros a saída não é o mesmo SQL. O formatador novo compara os tokens e deixa o SQL como estava. O atual
 * compara os caracteres sem o espaço: aplica os dois primeiros e, no terceiro, recusa o arquivo inteiro. */
suite("Formatador de SQL: defeitos conhecidos na saída", () => {
    test("defeito conhecido: '' vira dois literais", () => {
        assert.strictEqual(formatar("select 'a''b' from T"), "SELECT\n\t'a' 'b'\nFROM\n\tT");
    });

    test("defeito conhecido: 1E5 vira 1 com o apelido E5", () => {
        assert.strictEqual(formatar("select 1E5 from T"), "SELECT\n\t1 E5\nFROM\n\tT");
    });

    test("defeito conhecido: parênteses dobrados em volta de uma condição viram um só", () => {
        assert.ok(formatar("select A from T where ((B = 1))").endsWith("\n\t(B = 1)"));
    });

    test("defeito conhecido: nome entre aspas vira texto", () => {
        assert.strictEqual(formatar('select A as "Nome" from T'), "SELECT\n\tA AS 'Nome'\nFROM\n\tT");
    });
});
