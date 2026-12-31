import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { analisar } from "../../sintaxe/analisar";
import { comparar_nomes } from "../../sintaxe/avisos_de_nomes";
import { localizar_partes } from "../../sintaxe/partes_do_sql";
import { Problema, listar_problemas } from "../../sintaxe/problemas";
import { REGRAS, Regra, RegrasLigadas } from "../../sintaxe/regras";
import { ler_tokens } from "../../sintaxe/tokens";

const NOMES = Object.keys(REGRAS) as Regra[];
const TODAS: RegrasLigadas = Object.fromEntries(NOMES.map((regra) => [regra, true]));

const problemas = (texto: string, ligadas?: RegrasLigadas) => listar_problemas(texto, analisar(texto), ligadas);

/* Os avisos só dessa regra, sem nenhuma outra ligada */
const da_regra = (regra: Regra, texto: string): Problema[] =>
    problemas(texto, Object.fromEntries(NOMES.map((outra) => [outra, outra === regra])));

/* O que ficou sublinhado */
function sublinhados(regra: Regra, texto: string): string[] {
    return da_regra(regra, texto).map((p) => {
        assert.strictEqual(p.codigo, regra, p.mensagem);
        return texto.slice(p.inicio, p.fim);
    });
}

const acusa = (regra: Regra, texto: string, ...esperados: string[]) =>
    assert.deepStrictEqual(sublinhados(regra, texto), esperados, texto);
const aceita = (regra: Regra, ...textos: string[]) => textos.forEach((texto) => acusa(regra, texto));

suite("Avisos das regras da linguagem", () => {
    test("as configurações do package.json são as regras, com o mesmo padrão", () => {
        const pacote = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "package.json"), "utf8"));
        const configuracoes: { [nome: string]: { default: unknown } } = pacote.contributes.configuration.properties;
        const padroes = Object.entries(configuracoes)
            .filter(([nome]) => nome.startsWith("lsp.avisos."))
            .map(([nome, { default: padrao }]) => [nome.slice("lsp.avisos.".length), padrao]);
        assert.deepStrictEqual(Object.fromEntries(padroes), REGRAS);
    });

    test("sem configuração valem os padrões, e o que não foi configurado fica no padrão", () => {
        const fonte = "nTotal = nQtdPed;\nCur_X.AbrirCursor();";
        const codigos = (ligadas?: RegrasLigadas) => problemas(fonte, ligadas).map((p) => p.codigo);
        assert.deepStrictEqual(codigos(), ["definirFaltando"]);
        assert.deepStrictEqual(codigos({}), ["definirFaltando"]);
        assert.deepStrictEqual(codigos({ variavelSemValor: true }), ["variavelSemValor", "definirFaltando"]);
        assert.deepStrictEqual(codigos({ definirFaltando: false }), []);
    });

    test("comentarioSemFechar", () => {
        acusa("comentarioSemFechar", "nX = 1; @ total\r\nnY = 2; @ certo @", "@ total");
        aceita("comentarioSemFechar", 'aX = "a@b";', "/* a@b */ nX = 1;");
    });

    test("linhaLonga: sublinha só o que passa de 255, como informação", () => {
        const linha = (n: number) => "nX = 1;".padEnd(n - 1) + ";";
        aceita("linhaLonga", linha(255), linha(255) + "\r\n" + linha(255));
        acusa("linhaLonga", "nY = 1;\r\n" + linha(258) + "\r\nnZ = 1;", "  ;");
        assert.deepStrictEqual(da_regra("linhaLonga", linha(256)).map((p) => p.sugestao), [true]);
        assert.strictEqual(da_regra("comentarioSemFechar", "@ a")[0].sugestao, undefined);
    });

    test("nomeParecido: variável que não recebe valor", () => {
        acusa("nomeParecido", "nCodMsg = 1;\nnTotal = nCodMg + 1;\nnTotal = nCodMg;", "nCodMg");
        const [aviso] = da_regra("nomeParecido", "nCodMsg = 1;\nnTotal = nCodMg;");
        assert.strictEqual(aviso.mensagem, '"nCodMg" não recebe valor neste arquivo. Seria "nCodMsg"?');
        acusa("nomeParecido", 'Definir Alfa aNomCli;\nExecSql "DELETE FROM T WHERE NOM = :aNmoCli";', "aNmoCli");
        aceita(
            "nomeParecido",
            // * Recebe valor, inclusive em parâmetro de saída e no que não se sabe se é de saída
            "nCodMsg = 1;\nnCodMg = 2;\nnTotal = nCodMg;",
            'Definir Alfa aNomCli;\nIntParaAlfa(1, aNoCli);\naNomCli = aNoCli;',
            "nCodMsg = 1;\nBuscarCodigo(nCodMg);\nnTotal = nCodMg;",
            // * Outro nome que também existe no ERP, número diferente e só o prefixo diferente
            "nCodFor = 1;\nnTotal = nCodPor;",
            "nVlrTot1 = 1;\nnTotal = nVlrTot2;",
            "nCodEmp = 1;\nnTotal = CodEmp;"
        );
    });

    test("nomeParecido: objeto e função", () => {
        acusa("nomeParecido", 'Definir Cursor Cur_Cliente;\nCur_Clinte.SQL "SELECT 1 FROM T";', "Cur_Clinte");
        acusa("nomeParecido", "Funcao Calcular(); { nX = 1; }\nCalcula();\nCalcula();", "Calcula");
        acusa("nomeParecido", "Definir Alfa aX;\nIntParaAfa(1, aX);", "IntParaAfa");
        aceita("nomeParecido", "Definir Funcao Calcula();\nFuncao Calcular(); { nX = 1; }\nCalcula();", "OutraFuncao();");
    });

    test("definirFaltando", () => {
        acusa("definirFaltando", 'Cur_X.SQL "SELECT 1 FROM T";\nCur_X.AbrirCursor();', "Cur_X");
        acusa("definirFaltando", "nY = nTotal;\nDefinir Numero nTotal;\nnTotal = 1;", "nTotal");
        aceita(
            "definirFaltando",
            // * Campo de tela, serviço e lista de outro lugar
            "nX = E999ABC.CodEmp;\nOutro.Executar();\nLista.Proximo();",
            // * Declarada em outra função, como as regras de produção fazem
            "Funcao A(); { Definir Alfa aX; aX = \"a\"; }\nFuncao B(); { Definir Alfa aY; aY = aX; }",
            // * Variável do ERP
            "nX = VSCodEmp;\nDefinir Numero VSCodEmp;",
            // * Atribuída antes: o ERP aceita
            "nTotal = 1;\nnY = nTotal;\nDefinir Numero nTotal;"
        );
    });

    test("tipoErrado: atribuição", () => {
        const definir = "Definir Alfa aX; Definir Numero nX; Definir Data dX; Definir Cursor C;\n";
        acusa("tipoErrado", definir + 'nX = "1"; dX = aX; nX = "a" + nY;', '"1"', "aX", '"a" + nY');
        acusa("tipoErrado", definir + "aX = 10; aX = nX; aX = dX;", "10", "nX", "dX");
        aceita(
            "tipoErrado",
            definir + "nX = dX; dX = nX; dX = 0; aX = \"a\" + aX; nX = nX + 1;",
            // * Sem tipo certo: sem Definir, coluna de cursor, retorno de função e nX - 1
            definir + 'nSemDefinir = "a"; aX = C.CodEmp; aX = Calcular(1); aX = nX - 1;',
            // * Declarada com dois tipos: a do ERP não dá para saber
            "Definir Alfa xA; Definir Numero xA;\nxA = 1; xA = \"a\";"
        );
        // * Vale o Definir da própria função
        acusa("tipoErrado", 'Definir Alfa xA;\nFuncao F(); { Definir Numero xA; xA = 1; xA = "a"; }\nxA = "b";', '"a"');
    });

    test("tipoErrado: soma e comparação", () => {
        const definir = "Definir Alfa aX; Definir Numero nX;\n";
        acusa("tipoErrado", definir + 'aX = "Total: " + nX;', "nX");
        acusa("tipoErrado", definir + 'aX = "a" + (nX + 1) + "b";', "(nX + 1)");
        acusa("tipoErrado", definir + 'Se ((aX = 1) E (nX <> "")) nX = 2;', "aX = 1", 'nX <> ""');
        aceita("tipoErrado", definir + 'aX = "a" + aX + "b"; Se ((aX = "1") OU (nX > 0)) nX = nX + 1;');
    });

    test("cursorSemFechar", () => {
        const abrir = 'Definir Cursor Cur_X;\nCur_X.SQL "SELECT 1 FROM T";\nCur_X.AbrirCursor();\n';
        acusa("cursorSemFechar", abrir + "Cur_X.AbrirCursor();", "Cur_X.AbrirCursor()");
        assert.ok(da_regra("cursorSemFechar", abrir)[0].mensagem.includes('falta "Cur_X.FecharCursor();"'));
        acusa("cursorSemFechar", "Definir Alfa xH;\nSQL_Criar(xH);\nSQL_AbrirCursor(xH);", "SQL_AbrirCursor(xH)");
        aceita(
            "cursorSemFechar",
            abrir + "cur_x.fecharcursor();",
            abrir + "Funcao Sair(); { Se (nX = 1) Cur_X.FecharCursor(); }",
            // * Sem Definir aqui, quem fecha pode ser o outro arquivo
            "Cur_X.AbrirCursor();",
            "Definir Alfa xH;\nSQL_AbrirCursor(xH);\nSQL_FecharCursor(xH);",
            "Definir Alfa xH;\nSQL_AbrirCursor(xH);\nSQL_Destruir(xH);"
        );
    });

    test("cursorSemFechar: o de mesmo nome, com o Definir de outra função, é outro cursor", () => {
        const funcao = (nome: string, fim = "") =>
            `Funcao ${nome}(); { Definir Cursor Cur_X; Cur_X.SQL "SELECT 1 FROM T"; Cur_X.AbrirCursor(); ${fim}}\n`;
        const fechada = funcao("Um", "Cur_X.FecharCursor(); ");
        const [aviso, ...outros] = da_regra("cursorSemFechar", fechada + funcao("Dois"));
        assert.strictEqual(outros.length, 0);
        assert.ok(aviso.inicio > fechada.length);
        assert.match(aviso.mensagem, /tem o mesmo nome, mas é outro cursor$/);
        aceita(
            "cursorSemFechar",
            fechada + funcao("Dois", "Cur_X.FecharCursor(); "),
            // * Sem Definir próprio, vale o da função de cima: é o mesmo cursor
            funcao("Um") + "Funcao Dois(); { Cur_X.FecharCursor(); }",
            "Definir Cursor Cur_X;\nFuncao Um(); { Cur_X.AbrirCursor(); }\nFuncao Dois(); { Cur_X.FecharCursor(); }"
        );
    });

    test("variavelSemValor", () => {
        acusa("variavelSemValor", "nTotal = nQtdPed + nQtdPed;", "nQtdPed");
        acusa("variavelSemValor", 'Definir Cursor C;\nC.SQL "SELECT A FROM T WHERE A = :nQtdPed";', "nQtdPed");
        aceita(
            "variavelSemValor",
            "nQtdPed++;\nnTotal = nQtdPed;",
            "nTotal = DatSis + VSCodEmp + USU_TCab_USU_Num + E999ABC.CodEmp;",
            "Funcao F(Numero nQtdPed); { nTotal = nQtdPed; }",
            // * O valor vem depois no texto e antes na execução, com o VaPara que volta
            "Volta:\nSe (nQtdPed > 0) VaPara Sai;\nnQtdPed = 1;\nVaPara Volta;\nSai:\nnX = 1;",
            // * O valor pode vir de outro arquivo: da função chamada ou de quem chama esta
            "Definir Funcao BuscarPedido();\nBuscarPedido();\nnTotal = nQtdPed;",
            "Funcao Somar(); { nTotal = nQtdPed; }"
        );
        acusa("variavelSemValor", "Funcao Somar(); { nTotal = nQtdPed; }\nSomar();", "nQtdPed");
    });

    test("funcaoSemDefinir", () => {
        acusa("funcaoSemDefinir", "CalcularImposto(1);\nCalcularImposto(2);", "CalcularImposto");
        aceita(
            "funcaoSemDefinir",
            "Definir Funcao CalcularImposto();\nCalcularImposto(1);",
            "CalcularImposto(1);\nFuncao CalcularImposto(); { nX = 1; }",
            "Definir Alfa aX;\nINTPARAALFA(1, aX);",
            // * Só o Gestão de Pessoas (HCM) tem: não está no catálogo, que é o do ERP
            "RetFunEmp(1, 1, 1, DatSis);"
        );
    });

    test("função que não está no arquivo: diz qual é, para procurar nos outros", () => {
        const [sem_definir] = da_regra("funcaoSemDefinir", "CalcularImposto(1);");
        assert.strictEqual(sem_definir.funcao_de_fora, "calcularimposto");
        const [parecido] = da_regra("nomeParecido", "Funcao SomarItens(); { }\nSomarIten();");
        assert.strictEqual(parecido.funcao_de_fora, "somariten");
        const [variavel] = da_regra("nomeParecido", "nCodMsg = 1;\nnX = nCodMg;");
        assert.ok(variavel && !("funcao_de_fora" in variavel));
    });

    test("textoSemDefinir", () => {
        acusa("textoSemDefinir", 'aMsg = "a";\naMsg = "b" + aMsg;', "aMsg");
        aceita("textoSemDefinir", 'Definir Alfa aMsg;\naMsg = "a";', "nX = 1;", 'E999ABC.DesMsg = "a";', 'DesMsg = "a";');
    });

    test("colunasDoCursor", () => {
        const sql = (...sqls: string[]) => "Definir Cursor C;\n" + sqls.map((s) => `C.SQL "${s}";\n`).join("");
        acusa("colunasDoCursor", sql("SELECT A, B FROM T", "SELECT A FROM T", "SELECT A FROM U"), "C.SQL");
        assert.ok(
            da_regra("colunasDoCursor", sql("SELECT A, B FROM T", "SELECT A FROM T"))[0].mensagem.startsWith(
                "Este SELECT tem 1 coluna(s) e o da linha 2, no mesmo cursor, 2"
            )
        );
        aceita(
            "colunasDoCursor",
            sql("SELECT A, B FROM T", "SELECT MAX(A, B), T.C * 2 FROM T"),
            sql("SELECT A, B FROM T", "SELECT * FROM T", "SELECT T.* FROM T", "SELECT TOP 1 * FROM T"),
            'Definir Cursor C;\nC.SQL "SELECT A, B FROM T";\nC.SQL "SELECT " + aCampos + " FROM T";',
            // * Cada função com o seu cursor
            'Funcao A(); { Definir Cursor C; C.SQL "SELECT A FROM T"; }\nFuncao B(); { Definir Cursor C; C.SQL "SELECT A, B FROM T"; }'
        );
    });

    test("sqlSenior2", () => {
        const sql = (s: string) => `Definir Cursor C;\nC.SQL "${s}";`;
        const acusa_sql = (s: string, ...esperados: string[]) => acusa("sqlSenior2", sql(s), ...esperados);
        acusa_sql("SELECT T.CODEMP FROM TAB T, USO U WHERE T.CODEMP = U.CODEMP", "T", "U");
        acusa_sql("SELECT SUM(VLR) AS TOTAL, COD X FROM TAB", "TOTAL", "X");
        acusa_sql("SELECT TAB.COD FROM TAB LEFT JOIN USO ON TAB.COD = USO.COD", "JOIN");
        acusa_sql("SELECT CASE WHEN A = 1 THEN 2 ELSE 3 END FROM TAB", "CASE");
        acusa_sql("SELECT COD FROM (SELECT COD FROM TAB)", "SELECT");
        acusa_sql("SELECT NVL(COD, 0) FROM TAB", "NVL");
        acusa("sqlSenior2", 'ExecSql "UPDATE TAB SET A = ISNULL(B, 0)";', "ISNULL");
        for (const certo of [
            "SELECT TAB.COD, SUM(USO.VLR) FROM TAB, USO WHERE TAB.COD = USO.COD GROUP BY TAB.COD ORDER BY TAB.COD",
            "SELECT COD FROM TAB WHERE EXISTS (SELECT 1 FROM USO WHERE USO.COD = TAB.COD) AND COD IN (1, 2)",
            "SELECT DISTINCT COD FROM TAB WHERE NOM = 'case join' /* left join */",
            "SELECT TAB.COD COD FROM TAB",
        ])
            acusa_sql(certo);
    });

    test("AND e OR fora do SQL são um erro de sintaxe só, com o que usar no lugar", () => {
        const mensagens = (texto: string) => problemas(texto, TODAS).map((p) => `${p.codigo}: ${p.mensagem}`);
        const erro = (escrito: string, certo: string) => `sintaxe: "${escrito}" só existe no SQL: aqui use "${certo}"`;
        assert.deepStrictEqual(mensagens("nA = 1; nB = 2;\nSe ((nA = 1) AND (nB = 2)) nA = 2;"), [erro("AND", "E")]);
        assert.deepStrictEqual(mensagens("nA = 1;\nEnquanto (nA = 1) or (nA = 2) nA = 3;"), [erro("or", "OU")]);
        assert.deepStrictEqual(mensagens('Definir Cursor C;\nC.SQL "SELECT A FROM T WHERE A = 1 AND B = 2";'), []);
        assert.deepStrictEqual(mensagens("And = 1;\nnB = And;"), []);
    });

    test("com erro de sintaxe, espera o código ficar certo para o que depende do arquivo inteiro", () => {
        const fonte = 'Definir Cursor C;\nC.AbrirCursor();\nnY = nQtdPed; @ a\naMsg = "b";\n';
        const codigos = (texto: string) => problemas(texto, TODAS).map((p) => p.codigo);
        assert.deepStrictEqual(codigos(fonte), [
            "cursorSemFechar",
            "variavelSemValor",
            "comentarioSemFechar",
            "textoSemDefinir",
        ]);
        assert.deepStrictEqual(codigos(fonte + "nX = (1;"), ["sintaxe", "comentarioSemFechar"]);
    });

    test("cortado em qualquer ponto, com tudo ligado: poucos avisos, numa linha só e dentro do texto", () => {
        const fonte = [
            "Definir Cursor Cur_X; Definir Alfa aNome; Definir Funcao Calcular(Numero End pB);",
            'Cur_X.SQL "SELECT A, T.B BB \\ @ c @',
            '    FROM T, (SELECT CASE) X"; Cur_X.AbrirCursor();',
            'Enquanto (Cur_X.Achou) { aNome = "a" + Cur_X.A + :nX[1]; Calcular(nTotal); }',
            "Se ((nTotal = 1) AND (aNome = 1)) SQL_AbrirCursor(); Cur_X.FecharCursor(); @ fim",
        ].join("\r\n");
        for (let i = 0; i <= fonte.length; i++)
            for (const texto of [fonte.slice(0, i), fonte.slice(i), fonte.slice(0, i) + fonte.slice(i + 5)])
                for (const { inicio, fim } of problemas(texto, TODAS)) {
                    assert.ok(inicio >= 0 && fim <= texto.length && inicio < fim, `corte em ${i}`);
                    assert.ok(!/[\r\n]/.test(texto.slice(inicio, fim)), `corte em ${i}`);
                }
    });
});

suite("Apoio dos avisos", () => {
    test("comparar_nomes", () => {
        const casos: [string, string, ReturnType<typeof comparar_nomes>][] = [
            ["ncodmg", "ncodmsg", "certa"],
            ["ncodmssg", "ncodmsg", "certa"],
            ["ncodmep", "ncodemp", "certa"],
            ["ncodpor", "ncodfor", "duvidosa"],
            ["ncodemp", "ncodemp", undefined],
            ["ncodemp", "acodemp", undefined],
            ["codemp", "ncodemp", undefined],
            ["nvlr1", "nvlr2", undefined],
            ["nvlrt", "nvlrt1", undefined],
            ["ncodemp", "ncodfil", undefined],
            ["nqtd", "nqtde", undefined],
        ];
        for (const [a, b, esperado] of casos) assert.strictEqual(comparar_nomes(a, b), esperado, `${a} e ${b}`);
    });

    test("localizar_partes: posição no fonte, sem comentário e sem a barra que continua a linha", () => {
        const fonte = 'x = "SELECT T.A, \\ @ c @\r\n /* b */ :nX -- fim";';
        const texto = ler_tokens(fonte).find((t) => t.tipo === "texto")!;
        const partes = localizar_partes(texto);
        assert.deepStrictEqual(partes.map((p) => p.valor), ["select", "t.a", ",", ":nx"]);
        for (const { valor, inicio, fim } of partes) assert.strictEqual(fonte.slice(inicio, fim).toLowerCase(), valor);
    });
});
