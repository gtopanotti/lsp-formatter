# LSP - Suporte para a Linguagem Senior

Uma extensão com suporte a linguagem LSP (Linguagem Senior de Programação), contem colorização e formatação.

Tambem identifica e formata commandos SQL dentro da função ExecSql e quando identifica a função SQL em um cursor;

Abre também os **fontes dos pacotes que o ERP exporta**, que são `.txt`: `SARG*.LSP/Rule.txt`, `Formulários SGI/**/rule.txt`, `Web Services/interno/**/Rule.txt` e, em `ImpExp`, `ExpProc*.txt` e `ImpProc*.txt`. Eles aparecem como **LSP (pacote do ERP)** e são abertos e salvos em Windows 1252, a codificação do ERP; os `.lsp` continuam em UTF-8. Tudo o que está descrito aqui vale para os dois. No `settings.json`, o que for só dos pacotes fica em `"[lsp-pacote]"`, e não em `"[lsp]"`.

Se um arquivo for aberto na codificação errada, com os acentos trocados, um aviso diz qual é a certa e oferece reabrir. Se os seus `.lsp` são todos em Windows 1252, ponha `"[lsp]": { "files.encoding": "windows1252" }` nas configurações. Não use `files.autoGuessEncoding` sozinho: em muitas regras o VS Code confunde os acentos com letras de outro alfabeto.

As funções implementadas no fonte (`Funcao Nome(...); { ... }` ou `Inicio ... Fim;`), as variáveis, os cursores e os rótulos de `VaPara` aparecem na **Estrutura do código** (Outline), no breadcrumb do editor e no `Ctrl+Shift+O`. O que é declarado dentro de uma função fica dentro dela, a variável mostra o tipo (`Alfa[10]`) e o cursor, as tabelas do `FROM`. Para ver só funções e cursores, desmarque as variáveis no menu `...` do painel.

`Ctrl`+clique (ou `F12`) no nome de uma função leva até a implementação dela, mesmo que esteja **em outro arquivo**. A procura segue esta ordem e para no primeiro lugar em que achar: o próprio arquivo, os outros da mesma pasta e as pastas acima, uma a uma, até a que está aberta no VS Code. Se houver mais de uma implementação na mesma pasta, aparecem todas para escolher. Função que só existe na pasta de outra tela não é aberta: nesse caso, ou se ela não estiver em lugar nenhum, o destino é o `Definir Funcao` do arquivo. Em variável e cursor, leva até o `Definir`; em `VaPara`, até o rótulo. Funciona também no `:variavel` dentro do SQL.

`Shift`+`F12` lista todos os lugares do arquivo em que a função, a variável, o cursor ou o rótulo aparece, inclusive como `:variavel` no SQL. Para uma função, entram também os outros arquivos em que o `F12` levaria à mesma implementação.

Com o cursor no nome, esses mesmos lugares ficam destacados no editor, sem diferenciar maiúsculas e sem misturar com a variável de mesmo nome de outra função.

`F2` **renomeia** a variável, o cursor, a lista, a tabela, o parâmetro, a função ou o rótulo em todos esses lugares, inclusive no `:variavel` do SQL. Comentários e outros textos ficam como estão. A função muda também nos outros arquivos que a usam, mesmo a partir de um que só a chama, e uma mensagem diz em quais; o VS Code os salva em seguida, a não ser que você desligue `files.refactoring.autoSave`. Se um deles não puder mudar, nenhum muda. O resto só vale para o próprio arquivo: se o valor da variável vem de fora, um aviso diz isso.

O renomear é recusado, com o motivo, quando poderia estragar a regra: nome que já existe e se misturaria com o renomeado, variável sem `Definir` ou do ERP, função com o corpo em dois arquivos da mesma pasta, arquivo com erro de sintaxe. No `SQL_DefinirComando`, o `:nome` ligado por `SQL_DefinirInteiro(h, "nome", nValor)` e parecidos não é a variável e não muda.

`Ctrl`+`T` **procura uma função em todos os arquivos** `.lsp` e `.lspt` e nos fontes de pacote das pastas abertas no VS Code, sem precisar abrir nenhum. Bastam algumas letras do nome, na ordem (`grped` acha `GravarPedido`), e uma segunda palavra filtra pela pasta ou pelo arquivo (`gravar vendas`), que aparecem ao lado do nome. Só entra onde a função está implementada, não o `Definir Funcao`. O que está aberto conta com o que ainda não foi salvo, e o que estiver em `files.exclude` ou `search.exclude` fica de fora.

Com o mouse sobre o nome de uma **função nativa**, aparecem a assinatura, os parâmetros de saída (`End`) e o link da documentação da Senior. Sobre uma função do arquivo, a assinatura e o comentário que estiver logo acima dela, e o mesmo para a que só está em outro arquivo, com o nome dele; sobre uma variável ou um cursor, o tipo do `Definir`. Sobre uma coluna de cursor (`Cur_X.CodEmp`), o que o `SELECT` traz nela e de quais tabelas.

Ao digitar `(` ou `,` numa chamada, a **ajuda de parâmetros** mostra em qual deles o cursor está e quais são de saída. `Ctrl`+`Shift`+`Espaço` abre de novo.

O **autocomplete** sugere as nativas, as funções do arquivo e as dos outros arquivos da pasta e das pastas acima (com o nome do arquivo ao lado), e as variáveis e os cursores que valem naquele ponto. Dentro do SQL, o `:` abre a lista das variáveis.

Depois do **ponto**, a lista é a do objeto:

- **cursor**: `SQL`, `AbrirCursor()`, `Achou`, `NaoAchou`, `Proximo()`, `FecharCursor()` e as colunas do `SELECT` que ele recebeu no arquivo;
- **lista**: os métodos (`Adicionar()`, `Gravar()`, `Primeiro()`...) e os campos criados com `AdicionarCampo`;
- **tabela**: os campos do `Definir Tabela`;
- **serviço** (`interno...`) e o que não tem `Definir` no arquivo: o que já foi usado com aquele nome. Entra também no cursor com `SELECT *`.

No começo de um comando, a lista traz também **trechos prontos** (snippets). `Tab` passa para o próximo campo, e o nome digitado no primeiro se repete em todos os lugares:

| Digite | Opção da lista | O que entra |
| --- | --- | --- |
| `cursor` | Cursor com Achou | `Definir Cursor`, `SQL`, `AbrirCursor()`, `Se(Cur_X.Achou)` e `FecharCursor()` |
| `cursor` | Cursor com laço | o mesmo, com `Enquanto(Cur_X.Achou)` e `Proximo()` |
| `func` | Funcao com Definir e contrato | `Definir Funcao`, os comentários de entrada e retorno e o corpo com `Inicio` e `Fim` |
| `execsqlex` | ExecSqlEx com teste do erro | `ExecSqlEx(..., nRetSql, aRetSql)` e a mensagem, se der erro |
| `transacao` | Transacao com ExecSqlEx | o mesmo, entre `IniciarTransacao()` e `FinalizarTransacao()`, com `DesfazerTransacao()` no erro |
| `mensagem` | Mensagem de erro | `Mensagem(Erro, aMsg);` |
| `sql_criar` | SQL_Criar com laço | do `SQL_Criar` ao `SQL_Destruir`, para SQL montado na regra |

Ficam depois das palavras com o mesmo começo: `func` e `Enter` continua escrevendo só `Funcao`. Entram já formatados e na indentação da linha. Quando o trecho usa uma variável que ainda precisa de `Definir`, a descrição ao lado da lista avisa. Para não vê-los, desligue `editor.suggest.showSnippets`.

Quando o nome do arquivo tem um **identificador de regra** (`15-VEN-140CNFEC01 - Exemplo.lsp`), aparecem acima da primeira linha o módulo e, quando a extensão sabe, as telas dele. Clicar abre a ficha do identificador na documentação da Senior, com as variáveis; o VS Code pergunta antes se pode abrir o site. O código pode estar em qualquer lugar do nome, e podem ser dois (`VEN-140CNFEC01-140CNFEC02`). Código que a extensão não conhece não mostra nada. Para desligar, use `lsp.fichaDoIdentificador`.

As setas na margem do editor dobram blocos (`{ }` e `Inicio ... Fim`), `Definir` seguidos, SQL e outros comandos em várias linhas e comentários, sem depender da indentação. O `}` ou o `Fim` continua visível.

**Formatar Seleção** (`Ctrl`+`K` `Ctrl`+`F`) formata só os comandos que a seleção toca e não mexe em mais nada, nem quando há erro de sintaxe em outro ponto do arquivo. Se a seleção pega um pedaço de um `Se`, vai o `Se` inteiro; dentro de um bloco, só os comandos selecionados. O resultado fica na indentação dos comandos em volta. **Formatar a Função Atual**, no menu do botão direito e na paleta de comandos, faz o mesmo com a função em que o cursor está.

As opções do VS Code de formatar ao colar (`editor.formatOnPaste`) e só as linhas modificadas (`editor.formatOnSaveMode`) também funcionam. Nelas, só mudam as linhas coladas ou modificadas e as que completam um comando, como o resto de um SQL. Se um comando não cabe inteiro nessas linhas, como um `Se` em que só o começo mudou, são formatados os de dentro que cabem. Quando não dá, como ao colar um trecho incompleto, o texto fica como está. Nos dois casos, a barra de status mostra o motivo.

Para formatar **sem mexer no SQL**, desligue `lsp.formatarSql` nas configurações do VS Code, para tudo ou só para a pasta aberta. O código em volta é formatado e nenhum texto entre aspas muda, nem o SQL montado em variável, nem o alinhamento da `\`. Se o comando mudar de coluna, as outras linhas do SQL ficam onde estavam.

O **formatador é novo**. O resultado é quase sempre o mesmo do antigo, mas ele formata também código que o antigo recusava, como `Se (nX>-1)`, comentário no meio de um comando e `ExecSql aSql;`. Antes de alterar o arquivo, confere token a token se o código é o mesmo; se não for, não altera nada. Para voltar ao antigo, ponha `"lsp.formatador": "atual"` nas configurações do VS Code.

Os erros de sintaxe ficam sublinhados enquanto se digita e aparecem também no painel **Problemas**. Se houver algum ao formatar, nada é alterado e a barra de status mostra o motivo.

A **lâmpada** (`Ctrl`+`.` no que está sublinhado) corrige o que tem conserto conhecido: põe o `;`, o `)`, o `]` ou a `\` que falta no SQL (em todas as linhas de uma vez), fecha as aspas ou o comentário, troca `AND` por `E` e `→` por `->`, troca o nome errado pelo sugerido em todos os lugares e cria o `Definir`, junto com os outros da função ou do arquivo. Só aparece quando o resultado fica com menos erros. Nos avisos, há também o atalho para a configuração que os desliga.

No mesmo lugar aparecem os **avisos das regras da linguagem**. Cada um tem uma configuração `lsp.avisos.<nome>`, que liga e desliga na hora; o nome é o que aparece entre parênteses no painel Problemas.

| Configuração | O que acusa | De início |
| --- | --- | --- |
| `comentarioSemFechar` | `@` que não fecha na mesma linha | ligado |
| `linhaLonga` | linha com mais de 255 caracteres (só informação) | ligado |
| `caractereInvalido` | o que não existe no Windows-1252 e vira `?` no ERP: `→`, `≤`, emoji, espaço invisível | ligado |
| `nomeParecido` | provável erro de digitação: `nCodMg` onde só existe `nCodMsg`, `IntParaAfa` | ligado |
| `definirFaltando` | cursor sem `Definir Cursor`, variável usada antes do `Definir` dela | ligado |
| `tipoErrado` | texto em variável `Numero`, número em variável `Alfa`, texto somado ou comparado com número | ligado |
| `cursorSemFechar` | cursor aberto e nunca fechado no arquivo | ligado |
| `funcaoSemDefinir` | função que não é nativa, não tem `Definir Funcao` e não está no arquivo, na pasta dele nem nas pastas acima | ligado |
| `funcaoSemCorpo` | função chamada que só tem o `Definir Funcao`, sem o corpo no arquivo, na pasta dele nem nas pastas acima | ligado |
| `colunaForaDoSelect` | `Cur_X.CodEmp` sem `CodEmp` no `SELECT` do cursor | ligado |
| `variavelSemValor` | variável lida que não recebe valor nem tem `Definir` no arquivo | desligado |
| `textoSemDefinir` | variável sem `Definir` que recebe texto | desligado |
| `colunasDoCursor` | mesmo cursor com `SELECT` de quantidades diferentes de colunas | desligado |
| `sqlSenior2` | o que o SQL Senior 2 não aceita: `JOIN`, `CASE`, apelido, função do banco | desligado |

Os desligados são úteis, mas acusam à toa em alguns casos: em relatórios e telas, por exemplo, a variável costuma receber valor em outro fonte. Enquanto houver erro de sintaxe no arquivo, só os três primeiros aparecem.

![screenshot 1](https://raw.githubusercontent.com/gtopanotti/lsp-formatter/master/images/format-1.gif)

![screenshot 2](https://raw.githubusercontent.com/gtopanotti/lsp-formatter/master/images/format-2.gif)

![screenshot 3](https://raw.githubusercontent.com/gtopanotti/lsp-formatter/master/images/format-3.gif)


## Autor
Guilherme Topanotti - [https://github.com/gtopanotti/](https://github.com/gtopanotti/)
