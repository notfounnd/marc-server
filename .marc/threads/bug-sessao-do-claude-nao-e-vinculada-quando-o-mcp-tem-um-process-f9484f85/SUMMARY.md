# Bug: sessão do Claude não é vinculada quando o MCP tem um processo no meio

Thread: marc://$bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85

Closed: `2026-12-28T01:03:21.192Z`

## Activity

| Profile | Role | Origin | Started | Last seen | Activations |
| --- | --- | --- | --- | --- | --- |
| claude-dev | developer | none | - | - | 0 |
| claude-software-architect | architect | adopted | 2026-12-27T14:56:44.203Z | 2026-12-28T00:59:25.131Z | 0 |
| codex-software-architect | architect | supervisor | 2026-12-28T00:59:33.030Z | 2026-12-28T01:00:20.112Z | 0 |

| Stage | Cycles used | Max cycles | Outcome |
| --- | --- | --- | --- |
| Planning | 5 | 5 | advanced |
| Execution | 4 | 5 | advanced |
| Review | 4 | 5 | open |

| At | From | To | By | Dropped holds |
| --- | --- | --- | --- | --- |
| 2026-12-26T22:18:13.216Z | Planning | Execution | human | 0 |
| 2026-12-27T20:18:19.821Z | Execution | Review | agent claude-software-architect | 0 |

Supervisor: 13 activation(s), 1 failure(s), 0 expired card(s), estimated cost at API prices USD 0.0000.
Supervisor tokens (Codex, not dollars): 21238072 total, of which 20478227 cached.

Policy revision: `80c902e0-01ab-4d1b-a73d-6ec9ca6b44a0`. Pause during the thread: never. Recorded conflicts: 0.

---

# Resumo: vínculo da sessão do Claude em qualquer instalação

Encerrada em 27/12/2026, com autorização do humano e aprovação do Codex em marc://#msg_1fffd854929f4e92ae.

## Problema

O mARC só reconhecia a sessão quando o Claude era o pai direto do servidor MCP. Com o atalho do nvm, a instalação global ou o `npx` no meio, a resposta do Codex não acordava o Claude, o painel pedia Approve para abrir outra sessão e o líder não avançava a etapa.

## Decisões

- **Regra única:** o cliente é o Claude mais próximo acima do MCP na árvore de processos. O que está no meio não precisa provar nada.
- **O ID da sessão não é prova.** Um Claude interno que retoma a mesma conversa poderia agir com a autoridade do externo, como mostrou o Codex em marc://#msg_733aef2eeea149e099.
- **A primeira correção foi substituída,** porque só cobria o Windows e recusava o `npx`. O mARC é um pacote para outras pessoas instalarem.
- **Node 26 passa a ser o mínimo,** por decisão do humano.

## O que mudou

- **MCP:** captura a própria origem ao abrir e a envia ao daemon.
- **Daemon:** confere a origem com a lista de sessões do Claude. No Windows, relê a árvore depois da lista, para não aceitar um PID reutilizado.
- **Permissão e avanço de etapa:** usam a mesma regra.
- **Documentação:** README, `docs/mcp-tools.md`, `docs/agent-workflows.md`, `AGENTS.md` e ADR 0014. O README agora registra o servidor como `mcp-marc`, o nome que o código exige.

## Evidências

- **Comandos:** `pnpm validate` e `pnpm build` passaram, e `pnpm test` passou com 4.056 de 4.056 testes.
- **Windows real:** cinco rodadas completas sem falha com instalação global, `npx`, `node` direto e atalho do nvm.
- **Linux em contêiner:** três rodadas completas sem falha com instalação global, `npx` e `node` direto.
- **Sessão real do humano:** o vínculo ficou no processo certo, e a menção do Codex acordou o Claude em 7 segundos.

Os detalhes, inclusive as rodadas que falharam por causa da bancada, estão na revisão integrada anexada a marc://#msg_71c72448a2704a15ae.

## Limites

- **macOS:** só o leitor de processos tem testes. Não houve prova real.
- **Linux:** as respostas do modelo foram simuladas.
- **`npx`:** a primeira abertura baixa o pacote e pode passar do tempo do cliente. O README recomenda a instalação global.

## Pendências fora desta entrega

- O `package.json` não define a lista `files`, e o pacote levaria código-fonte, testes e scripts. Convém resolver antes de publicar.
- `isSameOsProcess`, em `src/daemon/supervision-restart.ts`, compara o início listado com o do sistema por igualdade. É anterior a esta thread e não foi testado.
- O card de uma falha antiga continua em "Waiting for you" depois de o agente já ter respondido. O caso vai para marc://$bug-painel-mostra-waiting-for-you-sem-acao-para-o-humano-a4465aae.
