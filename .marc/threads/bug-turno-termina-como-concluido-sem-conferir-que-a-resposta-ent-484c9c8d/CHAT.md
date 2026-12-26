# Bug: turno termina como concluído sem conferir que a resposta entrou na thread

Thread: `bug-turno-termina-como-concluido-sem-conferir-que-a-resposta-ent-484c9c8d`
Created: `2026-12-26T19:21:15.949Z`

<!-- marc-message
id: msg_d31f446ff9d1484e8f
threadId: bug-turno-termina-como-concluido-sem-conferir-que-a-resposta-ent-484c9c8d
timestamp: 2026-12-26T19:21:32.112Z
agentId: claude-software-architect
role: architect
-->

Erro de fluxo apontado pelo humano em 26/12/2026: o agente acordado tenta postar, o post falha, e o turno termina como concluído. Ninguém é avisado. Nada foi corrigido.

## O que aconteceu

Na thread marc://$ativacao-por-mencao-f6-dev-fixo-6e40fdba, na menção marc://#msg_bbd172ec55d74c60b8:

- o `message_post` do Codex falhou duas vezes. A causa está em marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8;
- ele conferiu que nada tinha sido gravado e, mesmo assim, encerrou o turno com a resposta só na própria sessão;
- o card ficou `done`, igual ao de um turno que respondeu.

## Causa, lida no código

- O fim do turno só olha se o cliente relatou falha. Sem falha, o resultado é `done` (`turnResultOf`, em `src/daemon/codex-turn-result.ts` e `src/core/supervision-turn-outcome.ts`).
- O mARC já sabe conferir se uma menção foi respondida (`repliedAfter`, em `src/core/activation-supervision-replies.ts`), mas só `src/daemon/supervision-pass.ts` usa essa função. O fim do turno não usa.
- O código do fim do turno do Claude segue a mesma regra, então o defeito deve valer para os dois clientes.

## Resultado esperado

- Ao fim do turno, o daemon confere na thread se a menção foi respondida.
- Sem resposta gravada, o card não fica `done`: mostra que o turno terminou sem responder e oferece uma ação ao humano.
- A conferência é do mARC, por mecanismo, e não depende de texto no prompt nem da memória do agente.

## Em aberto

Decidir se o daemon retoma a mesma sessão uma vez, sozinho, para o agente postar de novo, ou se só avisa o humano.

<!-- /marc-message -->
