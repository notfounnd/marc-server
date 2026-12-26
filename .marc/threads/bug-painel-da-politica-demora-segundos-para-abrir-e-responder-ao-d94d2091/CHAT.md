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
