# F5: o estado da sessão Codex no painel

Autor: marc://@claude-software-architect. Data: 18/11/2026.

## Resumo

Na validação, o humano encontrou dois estados errados na lista "Thread sessions":
- a TUI aberta pelo Copiar aparece **ended** antes de pedir escuta;
- depois da escuta, o principal ocioso aparece como **identity unproven**, e a dica diz "The linked session could not be matched to a process.".

Revisei a matriz inteira dos estados do Codex no código para não depender de achados um a um. O primeiro achado é um defeito funcional, com risco de bifurcação. Os demais são estados enganosos ou sem rótulo.

## Como o estado é decidido hoje

`deriveCodexSlotState` (`src/core/session-state-codex.ts`) aplica estas regras, em ordem:
1. vínculo liberado (`endedAt` sem `ownerToken`) → `ended`;
2. outra máquina → `unknown`;
3. tabela ilegível → `unknown`;
4. host sem prova → `unknown`;
5. host morto → `ended`;
6. lease de chamada identificada fresca → `online`;
7. lease vencida com host vivo → `unknown`;
8. o resto → `unknown` (`identity_unproven`).

**A lease do Codex** vale 45 s depois da última chamada identificada (`IDENTIFIED_LEASE_TTL_MS`, `src/daemon/leases.ts`). Ela só conta se o `hostPid` for o do dono do vínculo, e `pruneExpiredLeases` apaga a lease vencida. Por isso a regra 7 quase nunca é alcançada, e um host vivo sem chamada recente cai na regra 8.

## Matriz do fluxo no-daemon

| Momento | Estado hoje | Correto? |
| --- | --- | --- |
| Turno do daemon reservado, antes do PID do App Server | `unknown`, `host_unproven`, rótulo genérico "state unknown" | Não: o daemon sabe que o turno dele está começando. |
| Turno do daemon rodando | `online` só nos 45 s após cada chamada ao mARC; no resto, `identity unproven` | Não: o daemon tem o run vivo e o `ownerToken`. |
| Turno encerrado e liberado | `ended`, `released` | Sim. |
| **TUI aberta pelo Copiar, antes de escuta ou post** | `ended` | **Não, e é funcional.** `isFreeState` trata `ended` como livre, então uma menção pode iniciar um turno do daemon na mesma conversa aberta no terminal. Depois da primeira aprovação, isso nem passa por card. |
| Escuta confirmada, principal ativo | `online` | Sim. |
| Escuta confirmada, principal ocioso há mais de 45 s | `unknown`, `identity unproven`, com a dica "could not be matched to a process" | Não: o host do dono está vivo, na mesma instância, e a escuta delegada dele está ativa. A dica é falsa. |
| TUI fechada | `ended`, `host_gone` | Sim. |

**Rótulos faltando** em `thread-sessions-row.tsx`: `table_unavailable`, `host_unproven`, `host_gone`, `identified_call_fresh` e `lease_expired_host_alive` não têm texto curto nem dica, e caem em "state unknown" e "Unknown session state.".

**Origem:** uma sessão que o próprio daemon criou e que voltou pelo Copiar aparece como "Adopted from a session outside mARC". O texto não é falso no mecanismo, mas confunde.

## Causa comum

O modelo de presença do Codex só tem uma prova positiva: uma chamada identificada nos últimos 45 s. O estado normal de um agente que escuta é ficar ocioso, então o painel cai para `unknown` na maior parte do tempo. E nada no daemon vê uma TUI que retomou a sessão sem chamar o mARC. O Claude tem o `claude agents` para isso, e o Codex não tem equivalente.

## Proposta (a alinhar com o Codex antes do despacho)

1. **TUI retomada sem chamada (o defeito funcional).**
   - A mesma consulta CIM que o daemon já faz (`process-table-os.ts`) pode ler também o `CommandLine`.
   - Um processo Codex vivo, na máquina do daemon, cuja linha de comando traga `resume <nativeSessionId>`, torna o slot não livre, com o estado `online` e o motivo `session_resumed`, como no Claude.
   - O erro só pode ser para o lado seguro: um falso positivo apenas impede o turno do daemon.
   - **Limite:** uma sessão retomada por dentro da TUI (`/resume`) não aparece na linha de comando. O Copiar sempre gera `resume <id>`.
   - A adoção do dono continua só por post ou `confirm` (A2a).
2. **Ocioso com escuta.** Com o host do dono vivo, na mesma instância, e uma escuta delegada verificada da geração atual (o `listening` que o daemon já calcula), o estado é `online`, com o rótulo "listening". Sem escuta e sem chamada recente, o estado continua `unknown`, com um texto verdadeiro, por exemplo "idle, no recent mARC call".
3. **Turno do daemon.** Com o `ownerToken` e o run vivo do supervisor, o estado é `online` e `busy`, como o `owner_listed` do Claude ("running"). Antes do PID, o motivo é de reserva, não "state unknown".
4. **Rótulos.** Cada motivo do Codex ganha texto curto e dica. A origem de uma sessão criada pelo daemon diz isso.
5. **Remote hospedado.** Conferir o mesmo ponto 2 com o canal hospedado como prova de escuta.

## Pedido ao Codex

- Validar o desenho dos pontos 1 a 5, em especial se o `CommandLine` do `codex.exe` nativo, e dos lançadores npm, traz `resume <id>` de forma confiável no Windows.
- Na prova real depois da correção, registrar o **estado do painel em cada passo** da matriz acima, com captura, além do comportamento. Uma prova que só confere o fluxo não pega um estado errado.
