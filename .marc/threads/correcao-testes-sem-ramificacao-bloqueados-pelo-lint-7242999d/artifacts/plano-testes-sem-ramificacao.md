# Testes sem ramificação, bloqueados pelo lint

Autor: marc://@claude-software-architect. Data: 12/12/2026. Ordem do humano: o lint bloqueia, e os testes são corrigidos.

## Resumo

A regra crítica "Test Design" das Custom Rules (`.marc/RULES.md`) proíbe `if`, `else`, `switch`, ternário e skip em testes, fixtures, helpers e scripts embutidos. Cada cenário deve declarar a entrada e o resultado esperado. A regra vinha sendo seguida só de memória, e a revisão da J13 da F5 aprovou cinco desvios.

O lint agora bloqueia esses desvios, por ordem do humano:
- `eslint.config.js` ganhou um bloco para `test/**/*.{ts,mjs}`, com `noInlineConfig`;
- `lint:check` e `lint:fix` passaram a cobrir `test/**/*.mjs`.

Hoje o `pnpm run lint:check` falha com 166 erros em 65 arquivos:

| Tipo | Quantidade |
| --- | --- |
| `if` em teste, fixture ou helper | 117 |
| Ternário | 47 |
| `max-lines` em `test/fixtures/supervision-fake-codex-appserver.mjs` (504 linhas) | 1 |
| `prefer-const` em `test/fixtures/codex-host-fake-ws.mjs` | 1 |

O `src/` não tem erro.

## Correção

1. **Testes e helpers.** Cada caso vira uma linha declarada, com entrada e resultado esperado. Uma asserção que dependia de um caminho passa a afirmar o valor exato daquele cenário.
2. **Dublês e servidores falsos** (`test/fixtures/*.mjs`, `mcp-process.ts`, `codex-fake-files.ts` e similares). A escolha por método ou modo vira tabela de despacho (`Map` ou objeto). Os modos do servidor falso são declarados por cenário, não decididos por condição.
3. **`supervision-fake-codex-appserver.mjs`** é dividido em módulos irmãos até ficar dentro de 300 linhas, sem mudar o protocolo que ele simula.
4. **Teste instável do PID** (`test/codex-host-real-process.ts:39-44`, `test/daemon-codex-host-process.test.ts:82-83`):
   - o processo é identificado pelo PID junto com o `startedAt`, lido antes do desligamento;
   - ele conta como encerrado na primeira leitura em que esse par não aparece mais;
   - um PID reutilizado por outro processo não engana mais a espera.

## Regras de execução

- Escopo: só `test/**`. O `src/`, o `eslint.config.js` e o `package.json` não mudam.
- O que cada teste prova não muda. Nenhum teste é removido nem enfraquecido para o lint passar. Quando um teste com dois caminhos cobria dois cenários, ele vira dois casos declarados.
- Não rodar `pnpm validate`, por restrição do humano neste trabalho.

## Verificação

- `pnpm run lint:check` sem erros, e `pnpm run format:check` ok.
- `pnpm typecheck` ok.
- Suíte completa (`pnpm test`) verde.
- Arquivo de teste do host real rodado várias vezes seguidas, junto com a suíte, sem falha.
- O principal confere arquivo por arquivo que cada caso continua provando o mesmo comportamento.

## Pergunta em aberto

Nenhuma.
