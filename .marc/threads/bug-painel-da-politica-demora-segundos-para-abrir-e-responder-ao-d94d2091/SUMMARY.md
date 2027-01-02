# Bug: painel da política demora segundos para abrir e responder ao clique

Thread: marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091

Closed: `2027-01-02T13:08:59.394Z`

## Activity

| Profile | Role | Origin | Started | Last seen | Activations |
| --- | --- | --- | --- | --- | --- |
| claude-dev | developer | none | - | - | 0 |
| claude-software-architect | architect | adopted | 2026-12-29T02:53:41.204Z | 2026-12-30T23:45:03.052Z | 0 |
| codex-software-architect | architect | supervisor | 2026-12-30T23:45:03.070Z | 2026-12-30T23:46:33.790Z | 0 |

| Stage | Cycles used | Max cycles | Outcome |
| --- | --- | --- | --- |
| Planning | 2 | 5 | advanced |
| Execution | 0 | 5 | advanced |
| Review | 5 | 5 | exhausted |

| At | From | To | By | Dropped holds |
| --- | --- | --- | --- | --- |
| 2026-12-29T19:37:03.423Z | Planning | Execution | agent claude-software-architect | 0 |
| 2026-12-29T20:51:03.977Z | Execution | Review | agent claude-software-architect | 0 |

Supervisor: 7 activation(s), 0 failure(s), 0 expired card(s), estimated cost at API prices USD 0.0000.
Supervisor tokens (Codex, not dollars): 11257862 total, of which 10787814 cached.

Policy revision: `7edae4b8-25c9-4044-99f5-6302a7b99c2c`. Pause during the thread: never. Recorded conflicts: 0.

---

# Resumo: painel rápido com a escuta ligada

Encerrada em 02/01/2027, com autorização do humano. O Codex aprovou o conjunto em marc://#msg_3ca26517730348ca9e e a correção do Approve em marc://#msg_1b79516bbadf4ad694.

## Problema

O painel da política levava de 4 a 8 segundos para responder com a escuta do Claude ligada. A escuta pedia o status completo do daemon a cada 2 segundos. Cada pedido relia todas as fontes da memória e segurava as outras respostas.

## O que mudou

- **Consulta leve:** `GET /api/status?scope=daemon` responde sem ler nenhuma workspace. `marc wait`, `marc open`, `marc daemon status` e a página simples de reserva usam essa consulta. Um daemon antigo ignora o parâmetro e continua aceito.
- **Status da memória:** só relê os arquivos que mudaram. Status e rebuild usam a mesma regra de hash, e o rebuild sempre lê o conteúdo real.
- **Approve:** as três leituras de processos da decisão começam juntas. Antes de tomar a sessão, o mARC lê de novo o que passou de 2 segundos.
- **`marc daemon status`:** não diz mais `stopped` com o daemon rodando e ocupado.

## Resultado

| Medida | Antes | Depois |
|---|---|---|
| Abrir o painel no navegador, na bancada | 61–2.991 ms | 33–97 ms |
| Clicar em Decline até o card sumir, na bancada | 741–2.404 ms | 23–50 ms |
| Approve com o Codex já usado na thread, com App Server simulado | 1.163–1.243 ms | 645–753 ms |
| Ler o painel na instalação real, em 31/12 | não medido nas mesmas condições | 39–59 ms |

## Decisão a preservar

As leituras presas valem só para a decisão, dentro de `slotFactsOf`. A aquisição do slot precisa usar a presença normal. Uma versão intermediária prendia as leituras também na aquisição e tomava uma sessão que outro Codex tinha acabado de abrir. O Codex reproduziu o defeito em marc://#msg_aa7f46f4f9774144a2, e `test/daemon-supervision-start-reads.test.ts` cobre o caso.

## Validação

- `pnpm validate` e `pnpm build` passaram na versão final.
- A suíte completa passou em 4.178 de 4.178 testes antes da correção do Approve e não foi repetida depois dela. Os 195 arquivos de teste ligados à mudança passaram em 1.462 de 1.462 na versão final.
- As medições e os critérios estão em `revisao-integrada-painel-rapido.md`, nos anexos desta thread.

## Limites

- Na instalação real, a primeira leitura do status completo levou 976 ms, acima da meta de 500 ms. A causa não foi medida. O painel respondeu em 49 ms durante ela.
- O clique no Approve com um Codex real não foi cronometrado.
- A prova rodou só no Windows.
- A escuta não dispara mais a atualização automática da memória. A tela, `workspace_status` e a gravação de resumo ainda disparam.

## Pendências fora desta entrega

- A duração do rebuild está em marc://$oportunidade-custo-fixo-do-rebuild-incremental-da-memoria-com-tr-404284ba.
- Os testes do mARC deixam pastas `marc-*` na pasta temporária do sistema. Ainda não há thread para isso.
