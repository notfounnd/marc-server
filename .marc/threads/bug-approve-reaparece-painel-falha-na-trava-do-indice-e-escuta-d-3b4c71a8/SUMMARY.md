# Bug: Approve reaparece, painel falha na trava do índice e escuta do Claude fica retida

Thread: marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8

Closed: `2026-12-29T15:29:53.482Z`

## Activity

| Profile | Role | Origin | Started | Last seen | Activations |
| --- | --- | --- | --- | --- | --- |
| claude-dev | developer | none | - | - | 0 |
| claude-software-architect | architect | adopted | 2026-12-29T02:24:22.254Z | 2026-12-29T04:23:34.169Z | 0 |
| codex-software-architect | architect | supervisor | 2026-12-29T04:23:34.183Z | 2026-12-29T04:27:27.612Z | 0 |

| Stage | Cycles used | Max cycles | Outcome |
| --- | --- | --- | --- |
| Planning | 3 | 5 | advanced |
| Execution | 0 | 5 | advanced |
| Review | 1 | 5 | open |

| At | From | To | By | Dropped holds |
| --- | --- | --- | --- | --- |
| 2026-12-29T03:39:45.553Z | Planning | Execution | agent claude-software-architect | 0 |
| 2026-12-29T04:23:32.668Z | Execution | Review | agent claude-software-architect | 0 |

Supervisor: 4 activation(s), 0 failure(s), 0 expired card(s), estimated cost at API prices USD 0.0000.
Supervisor tokens (Codex, not dollars): 4753616 total, of which 4575133 cached.

Policy revision: `dbc1a725-a094-4daa-8214-cd238b96425b`. Pause during the thread: never. Recorded conflicts: 0.

---

# Resumo: motivo dos erros, trava no painel e Approve que reaparece

As ferramentas do mARC agora dizem por que recusaram uma chamada, o painel abre com a trava do índice ocupada, e o Approve fica bloqueado depois do clique até o estado novo chegar. Encerrada em 29/12/2026, com autorização do humano e aprovação do Codex em marc://#msg_bbd7008193f24d20b8.

**Entrega conjunta:** por decisão do humano, a mesma entrega resolve marc://$investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4, que encerra junto. O plano, a revisão e as evidências das duas ficam aqui.

## Problemas e causas

- **Motivo escondido:** `executeSafely` trocava qualquer erro por "Tool execution failed.". Em 26/12, a resposta do Codex passou do limite de tamanho e se perdeu sem explicação.
- **Trava do índice:** toda leitura de uma thread no painel regravava o índice inteiro sob trava e falhava depois de 10 s.
- **Approve:** o botão era liberado antes de o estado novo chegar, e fechar o painel perdia o bloqueio.
- **Escuta retida do Claude:** resolvida antes, em marc://$bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85.

## O que mudou

- **Erros esperados** têm código, motivo e detalhes seguros. Erro inesperado continua sem detalhe.
- **Gravação:** a ferramenta separa "não foi gravada" de "pode ter sido gravada, confira antes de postar de novo".
- **Ordem:** mensagem e thread são conferidas antes de avançar a etapa ou gastar uma reserva.
- **Anexos:** exigem uma thread existente e um nome sem pasta. Antes, um nome com `../` podia sobrescrever outro arquivo do `.marc`.
- **Leituras:** abrir uma thread não usa mais a trava do índice. As listagens tentam a trava uma vez e, se ela estiver ocupada, leem os arquivos.
- **Painel:** o card mostra "Sending…" até uma leitura posterior à resposta do daemon. O motivo de uma recusa fica no rodapé.

Os limites de mensagem não mudaram, e a escrita continua exigindo o ID completo.

## Evidências

- **Projeto:** `pnpm validate` e `pnpm build` passaram, e `pnpm test` passou com 4.149 de 4.149 testes.
- **Bancada isolada:** sete casos do Approve no navegador e o painel com a trava ocupada, em cinco rodadas sem falha. A versão anterior reproduziu os dois defeitos.
- **Codex real:** em cinco de cinco vezes, recebeu o motivo, encurtou a mensagem e gravou uma só.
- **Instalação do humano:** leituras do painel entre 13 e 57 ms, com a escuta desligada, e recusas com motivo, sem gravar nada.
- **Backlog do Playwright:** atualizado em marc://$oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a.

Os detalhes estão na revisão integrada anexada a esta thread.

## Limites

- **Trava de 26/12:** não se sabe quem a segurou. Uma trava abandonada ainda pode atrasar gravações.
- **Aprovar com sucesso:** no navegador, a resposta do daemon foi simulada. O clique não foi testado na instalação do humano, porque não havia card pendente.
- **Hook da tela:** não tem teste automático próprio.

## Pendências em outras threads

- **Turno que termina sem responder:** marc://$bug-turno-termina-como-concluido-sem-conferir-que-a-resposta-ent-484c9c8d. Era um dos critérios de aceite registrados aqui.
- **Lentidão do painel com a escuta ligada:** marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091.
- **Obrigação de mudar a etapa:** marc://$oportunidade-obrigacao-de-mudar-a-etapa-na-skill-e-criterio-de-c-294d458c.
