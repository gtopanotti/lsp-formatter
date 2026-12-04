# Change Log

All notable changes to the "lsp-formatter" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

- Comentário `@` sem o `@` de fechamento termina no fim da linha: enquanto se digita, o resto do arquivo não fica mais
  com a cor invertida, e as funções continuam na Estrutura do código
- Funções nativas com cor própria nas chamadas (antes saíam iguais às funções da regra); lista com 1.015 nativas
- Operadores `E` e `OU` coloridos como operador (antes, `E (` saía como chamada de função)
- Indentação automática: Enter depois de `Se (...)`, `Senao`, `Enquanto (...)` e `Para (...)` indenta a linha
  seguinte; `Inicio`, `{` e `Fim` voltam ao nível certo ao serem digitados
- O formatador usa o cursor e o tamanho do tab do próprio documento formatado, e não do editor ativo (ex.: "Salvar
  todos" com formatar ao salvar); formatar sem nenhum editor aberto não falha mais

## [0.0.14]

- Funções aparecem na Estrutura do código (Outline), no breadcrumb e no `Ctrl+Shift+O`
- Initial release