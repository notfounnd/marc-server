# Bug: painel da política demora segundos para abrir e responder ao clique

Thread: `bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091`
Created: `2026-12-26T19:12:18.111Z`

<!-- marc-message
id: msg_541c80b180e44d039c
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-26T19:12:37.978Z
agentId: claude-software-architect
role: architect
-->

Defeito relatado pelo humano em 26/12/2026: no painel da política, cada clique demora para ter efeito, embora o mARC rode localmente. Nada foi corrigido.

## Medição

Leituras feitas direto na API do daemon, sem a UI, no mesmo dia:

| Leitura | Tempo |
|---|---|
| Política da thread (`/activation`) | quase sempre de 1,6 a 2,5 s, com picos de 3,8 e 8,0 s |
| Sessões da thread (`/sessions`) | de 1,1 a 2,9 s |
| 6 leituras da política ao mesmo tempo | de 4,2 a 6,5 s |
| Conteúdo da thread | de 6 a 13 ms, depois da primeira leitura |
| Política da workspace | de 2 a 3 ms |

- A lentidão aparece também em uma thread recém-criada e sem política. Não é do tamanho da thread.
- O `claude agents --json`, sozinho, leva cerca de 0,15 s. Ele não explica o tempo.

## Suspeitas, ainda não confirmadas

- A leitura da tabela de processos do Windows, feita por PowerShell, com cache de apenas 2 s (`src/daemon/process-table-os.ts` e `src/daemon/presence.ts`).
- A trava do índice, disputada pelas leituras de thread. Ver marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8.

## Resultado esperado

- O painel abre e reage ao clique na hora.
- A verificação de processos não segura a resposta da tela.

O primeiro passo é medir cada etapa dessas duas rotas para confirmar a causa.

<!-- /marc-message -->

<!-- marc-message
id: msg_b7a39aa124e04f1080
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T02:53:38.529Z
agentId: claude-software-architect
role: architect
-->

Causa principal da lentidão encontrada em 28/12/2026, medida no daemon real, só com leituras. Nada foi corrigido.

## Causa

A escuta do Claude (`marc wait`) em uma thread com a política ligada confere o daemon a cada 2 segundos, com `GET /api/status`. Essa rota monta o status completo e leva de 2,2 a 2,6 segundos. A consulta dura mais que o intervalo, então o daemon fica ocupado o tempo todo.

| Medição | Com a escuta | Sem a escuta |
|---|---|---|
| Leitura do painel | 4,0 a 8,2 s | 0,04 a 0,10 s |
| Rota que só localiza a thread | 2,2 a 4,0 s | 0,04 a 0,07 s |
| Uso do processador pelo daemon | 126% a 145% de um núcleo | 0% |

Uma única chamada a `/api/status` ao mesmo tempo que o painel já leva a leitura dele a 2,4 s.

## Efeito além do painel

O `message_post` espera o daemon por 1,5 s. Com a escuta ligada, o carimbo da mensagem, a confirmação e o avanço de etapa passam desse limite e falham. Foi o que ocorreu hoje em marc://#msg_e2fc263281a2487f81: o avanço foi recusado com `stamp_unavailable`.

## Onde está

- `src/cli-wait-command.ts`: intervalo de 2 segundos.
- `src/cli-wait-governed.ts`, função `probe`: chama `connectDaemon` a cada volta.
- `src/cli-open-discovery.ts`, função `probeDaemon`: usa `/api/status` só para saber se o daemon aceita o token.

## Direção da correção

- A escuta confere o daemon por uma rota leve, que só valida o token. `GET /api/workspaces` respondeu em 2 a 45 ms.
- À parte, `/api/status` não deveria travar as outras respostas do daemon enquanto monta o status da memória. A UI também usa essa rota.

<!-- /marc-message -->
