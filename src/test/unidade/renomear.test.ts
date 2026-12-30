import * as assert from "assert";
import { Vizinho, avisar_outros_arquivos } from "../../sintaxe/fora_do_arquivo";
import { achar_alvo, renomear } from "../../sintaxe/renomear";

/* O cursor é o "|" do fonte. Devolve o fonte já com o nome novo ou o motivo da recusa. */
function ler(fonte: string) {
    const offset = fonte.indexOf("|");
    assert.ok(offset >= 0, "falta o cursor: " + fonte);
    return { texto: fonte.replace("|", ""), offset };
}
function trocar(fonte: string, novo: string): string {
    const { texto, offset } = ler(fonte);
    const r = renomear(texto, offset, novo);
    return "recusa" in r ? "RECUSA: " + r.recusa : r.texto;
}
function recusa(fonte: string, novo: string, motivo: RegExp) {
    assert.match(trocar(fonte, novo), new RegExp("^RECUSA: .*" + motivo.source, motivo.flags), fonte + " -> " + novo);
}

suite("Renomear: o que muda", () => {
    test("variável: declaração, usos e :bind, sem comentário, texto, coluna e campo", () => {
        const antes = [
            "Definir Numero n|Cod; @ nCod @",
            "Definir Tabela tPos[nCod] = { Numero nCod; };",
            "NCOD = nCod + 1; tPos[nCod].nCod = Cur_X.nCod;",
            'Cur_X.SQL "SELECT nCod FROM T   \\',
            "           WHERE Cod = :nCod    \\",
            '             AND X = :BLOB(nCod)";',
            'ExecSqlEx("DELETE T WHERE C=:NCOD AND H = \'HH24:nCod\'", nErro, aMsg);',
            'Mensagem(Retorna, "nCod :nCod");',
        ].join("\n");
        const depois = [
            "Definir Numero nCodigo; @ nCod @",
            "Definir Tabela tPos[nCodigo] = { Numero nCod; };",
            "nCodigo = nCodigo + 1; tPos[nCodigo].nCod = Cur_X.nCod;",
            'Cur_X.SQL "SELECT nCod FROM T   \\',
            "           WHERE Cod = :nCodigo    \\",
            '             AND X = :BLOB(nCodigo)";',
            'ExecSqlEx("DELETE T WHERE C=:nCodigo AND H = \'HH24:nCod\'", nErro, aMsg);',
            'Mensagem(Retorna, "nCod :nCod");',
        ].join("\n");
        assert.strictEqual(trocar(antes, "nCodigo"), depois);
        assert.strictEqual(trocar(antes.replace("|", "").replace("NCOD =", "NC|OD ="), " nCodigo "), depois);
    });

    test("cursor, lista, tabela, serviço e rótulo", () => {
        assert.strictEqual(
            trocar('Definir Cursor C|ur_A;\nCur_A.SQL "SELECT 1 FROM Cur_A";\nCur_A.AbrirCursor();', "Cur_B"),
            'Definir Cursor Cur_B;\nCur_B.SQL "SELECT 1 FROM Cur_A";\nCur_B.AbrirCursor();'
        );
        assert.strictEqual(trocar("Definir Lista lA;\nl|A.Gravar();", "lB"), "Definir Lista lB;\nlB.Gravar();");
        assert.strictEqual(
            trocar("Definir Tabela tA[2] = { Numero nX; };\nt|A[1].nX = 1;", "tB"),
            "Definir Tabela tB[2] = { Numero nX; };\ntB[1].nX = 1;"
        );
        assert.strictEqual(
            trocar("Definir interno.com.wsA wsA;\nw|sA.Executar();", "wsB"),
            "Definir interno.com.wsA wsB;\nwsB.Executar();"
        );
        assert.strictEqual(trocar("Se (nX = 1) VaPara F|im1;\nFIM1:\nnX = 2;", "Final"), "Se (nX = 1) VaPara Final;\nFinal:\nnX = 2;");
    });

    test("função: Definir Funcao, implementação e chamadas, sem o método de mesmo nome", () => {
        assert.strictEqual(
            trocar("Definir Funcao Gravar();\nGRAVAR(); lX.Gravar();\nFuncao G|ravar(); { }", "Salvar"),
            "Definir Funcao Salvar();\nSalvar(); lX.Gravar();\nFuncao Salvar(); { }"
        );
    });

    test("parâmetro: na função e no Definir Funcao dela, de qualquer um dos dois", () => {
        const depois =
            "Definir Funcao A(Numero pCod);\nDefinir Funcao B(Numero pVal);\n" +
            "Funcao A(Numero pCod); { nX = pCod; }\nFuncao B(Numero pVal); { nX = pVal; }";
        const antes = depois.replace(/pCod/g, "pVal");
        assert.strictEqual(trocar(antes.replace("nX = pVal", "nX = p|Val"), "pCod"), depois);
        assert.strictEqual(trocar(antes.replace("A(Numero pVal", "A(Numero p|Val"), "pCod"), depois);
    });

    test("só a do mesmo escopo", () => {
        const fonte = "Definir Numero nX;\nFuncao A(); { Definir Numero nX; nX = 1; }\nFuncao B(); { nX = 2; }";
        assert.strictEqual(
            trocar(fonte.replace("nX = 1", "n|X = 1"), "nY"),
            "Definir Numero nX;\nFuncao A(); { Definir Numero nY; nY = 1; }\nFuncao B(); { nX = 2; }"
        );
        assert.strictEqual(
            trocar(fonte.replace("nX = 2", "n|X = 2"), "nY"),
            "Definir Numero nY;\nFuncao A(); { Definir Numero nX; nX = 1; }\nFuncao B(); { nY = 2; }"
        );
    });

    test("só trocar maiúsculas é permitido", () => {
        assert.strictEqual(trocar("Definir Alfa anome;\na|nome = ANOME;", "aNome"), "Definir Alfa aNome;\naNome = aNome;");
    });
});

suite("Renomear: SQL_DefinirComando", () => {
    const COMANDO = 'Definir Numero n|Cod;\nSQL_DefinirComando(h, "SELECT 1 FROM T WHERE C = :nCod");';

    test("com o SQL_Definir, o :nome é do comando: fica igual, com o texto que o liga", () => {
        const ligado = COMANDO + '\nSQL_DefinirInteiro(h, "nCod", nCod);\nExecSql "DELETE T WHERE C = :nCod";';
        assert.strictEqual(
            trocar(ligado, "nX"),
            'Definir Numero nX;\nSQL_DefinirComando(h, "SELECT 1 FROM T WHERE C = :nCod");' +
                '\nSQL_DefinirInteiro(h, "nCod", nX);\nExecSql "DELETE T WHERE C = :nX";'
        );
        recusa(ligado.replace("|", "").replace("C = :nCod", "C = :n|Cod"), "nX", /parâmetro do SQL_DefinirComando/);
        // * A variável pode ganhar o nome que só o parâmetro usa
        assert.match(trocar(COMANDO.replace("n|Cod", "x|Cod") + '\nSQL_DefinirInteiro(h, "nCod", xCod);', "nCod"), /"nCod", nCod\)/);
    });

    test("sem o SQL_Definir, o ERP procura a variável: muda junto", () => {
        assert.match(trocar(COMANDO, "nX"), /C = :nX"/);
    });

    test("o SQL montado em variável segue até o comando", () => {
        const montado =
            'Definir Numero n|Cod;\naSql = "SELECT 1 FROM T ";\naSql = aSql + "WHERE C = :nCod";\naFim = aSql;\n' +
            'SQL_DefinirComando(h, aFim);\nSQL_DefinirInteiro(h, "nCod", nCod);';
        assert.match(trocar(montado, "nX"), /C = :nCod"[^]*"nCod", nX\)/);
        assert.match(trocar(montado.replace(/\nSQL_Definir[^]*/, "\nExecSqlEx(aFim, nErro, aMsg);"), "nX"), /C = :nX"/);
        assert.match(trocar(montado.replace(/\nSQL_Definir[^]*/, '\nCur_X.SQL "SELECT 1 __Inserir(:aFim)";'), "nX"), /C = :nX"/);
        const devolvido =
            'Funcao Montar(Alfa End pSql); { pSql = "DELETE T WHERE C = :nCod"; }\nDefinir Numero n|Cod;\n' +
            "Montar(aSql);\nExecSqlEx(aSql, nErro, aMsg);";
        assert.match(trocar(devolvido, "nX"), /C = :nX"/);
    });

    test("na dúvida, recusa", () => {
        const texto = 'Definir Numero n|Cod;\naSql = "DELETE T WHERE C = :nCod";\n';
        const motivo = /Não dá para saber se o ":nCod" do texto da linha/;
        recusa(texto, "nX", motivo);
        recusa(texto + "ExecutarEmOutroArquivo(aSql);", "nX", motivo);
        recusa(texto + "GeraLog(aSql);", "nX", motivo);
        assert.match(trocar('Definir Numero n|Cod;\naMsg = "Valor :nCod";\nGeraLog(aMsg);', "nX"), /"Valor :nCod"/);
        const comando = 'SQL_DefinirComando(h, aSql);\nSQL_DefinirInteiro(h, "nCod", nCod);\n';
        recusa(texto + comando + "ExecSqlEx(aSql, nErro, aMsg);", "nX", motivo);
        // * O parâmetro foi ligado em outro comando
        recusa(texto + "SQL_DefinirComando(g, aSql);\n" + comando.replace("aSql", '"SELECT 1"'), "nX", motivo);
        // * Montado numa função e executado em outra, que tem a sua própria nCod
        recusa(
            'Funcao A(); { Definir Numero n|Cod; aSql = "DELETE T WHERE C = :nCod"; }\n' +
                "Funcao B(); { Definir Numero nCod; ExecSqlEx(aSql, nErro, aMsg); }",
            "nX",
            motivo
        );
    });
});

suite("Renomear: recusas", () => {
    test("o que não é do arquivo", () => {
        recusa("Mens|agem(Retorna, aMsg);", "Avisar", /função nativa/);
        recusa("Calc|ular(nX);", "Somar", /não está neste arquivo/);
        recusa("Definir Funcao Calcular();\nCalc|ular();", "Somar", /corpo da função "Calcular" está em outro arquivo/);
        recusa("Definir Funcao Calcular(Numero p|Val);", "pX", /corpo desta função está em outro arquivo/);
        recusa("n|X = 1;", "nY", /não tem "Definir"/);
        recusa("Definir Alfa VSCod|Pro;", "aCodPro", /variável do ERP/);
        recusa("Definir Alfa E001|XYZ_CodEmp;", "aCodEmp", /variável do ERP/);
        recusa("VaPara F|im1;", "Final", /Não há o rótulo/);
    });

    test("o que não é nome de variável, função ou rótulo", () => {
        recusa("De|finir Alfa aX;", "x", /palavra reservada/);
        recusa("nX = Cur_X.Cod|Emp;", "x", /antes do ponto/);
        recusa("Definir Tabela tA[2] = { Numero n|X; };", "x", /campo de uma tabela/);
        recusa("Definir Alfa aX; @ a|X @", "x", /Ponha o cursor/);
        recusa('Definir Alfa aX;\nMensagem(Erro, "a|X");', "x", /Dentro de um texto/);
        recusa('Definir Alfa aX;\nMensagem(Erro, ":a|X");', "x", /texto que não é SQL/);
        for (const fonte of ["|", "nX = 1|0;", "nX |  = 1;"]) assert.match(trocar(fonte, "x"), /^RECUSA/);
    });

    test("a grafia separa a variável do ERP da que só começa parecido", () => {
        for (const nome of ["VSCodEmp", "vsCodEmp", "vscodemp", "VSCODEMP", "FinPeCodFil", "USU_TCab_USU_Num"])
            recusa(`Definir Alfa |${nome};`, "aX", /variável do ERP/);
        for (const nome of ["vSitTit", "VSitTit", "vSaldo", "Final", "finalizou"]) {
            assert.strictEqual(trocar(`Definir Alfa |${nome};`, "aX"), "Definir Alfa aX;");
            assert.strictEqual(trocar("Definir Alfa a|X;", nome), `Definir Alfa ${nome};`);
        }
    });

    test("com erro de sintaxe no arquivo", () => {
        recusa("Definir Numero n|X;\nSe (nX = 1\n{ nX = 2; }", "nY", /erro de sintaxe da linha 2/);
    });

    test("nome novo inválido", () => {
        const fonte = "Definir Numero n|X;";
        for (const novo of ["", "n X", "1X", "_nX", "nÇ", "n-X", "n.X", ":nX"]) recusa(fonte, novo, /não serve como nome/);
        for (const novo of ["Fim", "definir", "E", "End", "Erro"]) recusa(fonte, novo, /palavra reservada/);
        recusa(fonte, "intparaalfa", /função nativa/);
        for (const novo of ["DatSis", "VSCodEmp", "vsCodEmp", "FinCodEmp", "E001XYZ_CodEmp"])
            recusa(fonte, novo, /variável do ERP/);
        recusa(fonte, "n".repeat(101), /no máximo 100/);
    });
});

suite("Renomear: nome que já existe", () => {
    const mistura = (fonte: string, novo = "nY") => recusa(fonte, novo, /se misturaria/);

    test("no mesmo escopo, sem diferenciar maiúsculas", () => {
        mistura("Definir Numero n|X;\nDefinir Numero nY;", "NY");
        mistura("Funcao A(Numero n|X, Numero nY); { }");
        mistura("Funcao Um(); { }\nFuncao D|ois(); { }", "Um");
        mistura("Funcao Um(); { }\nOutra();\nU|m();", "Outra");
    });

    test("o renomeado captura os usos do outro", () => {
        // * A do arquivo, usada dentro da função
        mistura("Definir Numero nY;\nFuncao A(); { Definir Numero n|X; nX = nY; }");
        // * Sem Definir, no código e no SQL
        mistura("Definir Numero n|X;\nnY = 1;");
        mistura('Definir Numero n|X;\nExecSql "DELETE T WHERE C = :nY";');
        mistura("Funcao A(); { Definir Numero n|X; }\nFuncao B(); { nY = 1; }");
        // * A que hoje vem de uma função mais acima
        mistura("Funcao A(); { Definir Alfa nY; }\nFuncao B(); { Definir Alfa n|X; }\nFuncao C(); { nZ = nY; }");
    });

    test("o outro captura os usos do renomeado", () => {
        mistura("Definir Numero n|X;\nFuncao A(); { Definir Numero nY; nY = nX; }");
        mistura("Definir Numero n|X;\nFuncao A(Numero nY); { nY = nX; }");
        mistura("Funcao A(); { Definir Alfa n|X; }\nFuncao B(); { Definir Alfa nY; }\nFuncao C(); { nZ = nX; }");
    });

    test("de outra espécie", () => {
        recusa("Definir Numero n|X;\nFuncao Somar(); { }", "Somar", /já é o nome de uma função neste arquivo \(linha 2\)/);
        recusa("nTotal = 1;\nFuncao S|omar(); { }", "nTotal", /já é o nome de uma variável/);
        recusa("Definir Numero n|X;\nFinal:\nnX = 1;", "Final", /já é o nome de um rótulo/);
    });

    test("sem mistura, aceita: outra função, comentário, coluna, campo e texto", () => {
        const outra = "Funcao B(); { Definir Numero nY; nY = 1; }";
        assert.strictEqual(
            trocar("Funcao A(); { Definir Numero n|X; }\n" + outra, "nY"),
            "Funcao A(); { Definir Numero nY; }\n" + outra
        );
        const resto = '@ nY @\nCur_X.nY = 1;\nDefinir Tabela tA[1] = { Numero nY; };\naX = "nY";';
        assert.strictEqual(trocar("Definir Numero n|X; " + resto, "nY"), "Definir Numero nY; " + resto);
    });
});

suite("Renomear: outros arquivos da pasta", () => {
    const avisar = (fonte: string, ...textos: string[]) => {
        const { texto, offset } = ler(fonte);
        const alvo = achar_alvo(texto, offset);
        if ("recusa" in alvo) throw new Error(alvo.recusa);
        const vizinhos: Vizinho[] = textos.map((t, i) => ({ nome: `${i + 1}.lsp`, texto: t }));
        return avisar_outros_arquivos(texto, alvo, vizinhos);
    };

    test("função: avisa se outro a usa sem ter o corpo", () => {
        const fonte = "Funcao G|ravar(); { }";
        assert.strictEqual(avisar(fonte, "@ Gravar(); @", "Funcao Gravar(); { }\nGravar();", "Gravar = 1;"), undefined);
        assert.match(avisar(fonte, "nX = 1;", "GRAVAR();", "Definir Funcao Gravar();")!, /usada em: 2\.lsp, 3\.lsp\.$/);
        const muitos = Array(5).fill("Gravar();");
        assert.match(avisar(fonte, ...muitos)!, /1\.lsp, 2\.lsp, 3\.lsp e mais 2\.$/);
    });

    test("variável: avisa se o valor vem de fora ou é lido fora", () => {
        assert.match(avisar("Definir Alfa aT|ip;\nSe (aTip = \"\") nX = 1;")!, /não recebe valor aqui/);
        assert.match(avisar("Definir Alfa aT|ip;\naX = aTip;", "aTip = \"1\";", "aY = aTip;")!, /recebe valor em: 1\.lsp\.$/);
        assert.match(avisar("Definir Alfa aT|ip;\naTip = \"1\";", "aY = aTip;")!, /é lida em: 1\.lsp\.$/);
    });

    test("variável: o mesmo nome em outro arquivo, sozinho, não é motivo", () => {
        assert.strictEqual(avisar("Definir Alfa aT|ip;\naTip = \"1\";\naX = aTip;", "aTip = \"1\"; aY = aTip;"), undefined);
        assert.strictEqual(avisar("Definir Alfa aT|ip;\naTip = \"1\";", "aTip = \"2\"; aY = aTip;"), undefined);
        assert.strictEqual(avisar("Definir Cursor C|ur_X;\nCur_X.AbrirCursor();", "Cur_X.AbrirCursor();"), undefined);
        assert.strictEqual(avisar("Funcao A(Numero p|X); { nY = pX; }", "pX = 1;"), undefined);
    });
});

suite("Renomear: código pela metade", () => {
    test("cortado em qualquer ponto e com o cursor em qualquer lugar, não lança exceção", () => {
        const texto =
            'Definir Funcao A(Numero p);\nFuncao A(Numero p); { aS = "X :p"; SQL_DefinirComando(h, aS); ' +
            'SQL_DefinirInteiro(h, "p", p); Cur.SQL "Y = :p __Inserir(:aS)"; VaPara R; R: tX[p].c = A(p); }';
        for (let i = 0; i <= texto.length; i++)
            for (const parte of [texto.slice(0, i), texto.slice(i)])
                for (let offset = 0; offset <= parte.length; offset += 5) {
                    achar_alvo(parte, offset);
                    renomear(parte, offset, "novo");
                }
    });
});
