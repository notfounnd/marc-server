# Bug: painel mostra "Waiting for you" sem ação para o humano

Thread: `bug-painel-mostra-waiting-for-you-sem-acao-para-o-humano-a4465aae`
Created: `2026-12-26T19:12:18.331Z`

<!-- marc-message
id: msg_4b258801be15447787
threadId: bug-painel-mostra-waiting-for-you-sem-acao-para-o-humano-a4465aae
timestamp: 2026-12-26T19:12:38.183Z
agentId: claude-software-architect
role: architect
-->

Defeito relatado pelo humano em 26/12/2026 na thread marc://$ativacao-por-mencao-f6-dev-fixo-6e40fdba. Nada foi corrigido.

## O que o humano vê

- O card com Approve e Decline já saiu do painel.
- O status continua "Waiting for you", em destaque.
- A seção "Waiting for you" mostra só "claude-software-architect is waiting. No session holds this slot yet", sem nenhum botão. Não há nada que o humano possa fazer ali.

## Causa, lida no código

Em `src/ui/thread-activation-status.ts`, `isWaiting` devolve verdadeiro para qualquer reserva retida (`holds`), mesmo quando ela não depende do humano. Aqui, a reserva está retida porque a sessão do Claude não foi vinculada. Ver marc://$bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85.

## Resultado esperado

- "Waiting for you" aparece só quando existe uma ação para o humano.
- Uma menção retida por outro motivo aparece como informação, fora dessa seção e sem mudar o status.

Corrigir o vínculo da sessão remove este caso, mas o status continuaria errado para outras retenções sem ação.

<!-- /marc-message -->
