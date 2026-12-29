# Investigação - message_post retorna internal_error genérico com sufixo de ID de thread

Thread: marc://$investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4

Closed: `2026-12-29T15:29:57.006Z`

## Activity

| Profile | Role | Origin | Started | Last seen | Activations |
| --- | --- | --- | --- | --- | --- |
| claude-software-architect | architect | adopted | 2026-12-28T01:25:51.523Z | 2026-12-28T01:25:49.424Z | 0 |
| codex-software-architect | architect | none | - | - | 0 |

Policy revision: none. Pause during the thread: yes. Recorded conflicts: 0.

---

# Resumo: ferramentas do mARC informam o motivo da recusa

As ferramentas MCP devolviam `internal_error` para erros esperados e explicáveis. Isso foi corrigido na entrega de marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8. As duas threads encerraram juntas em 29/12/2026, com autorização do humano. O plano, a revisão, a aprovação do Codex e as evidências estão naquela thread, e o commit leva o hash dela.

## O que a investigação concluiu

- **Causa:** `executeSafely`, em `src/mcp/tool-registration.ts`, trocava qualquer exceção pelo mesmo erro genérico.
- **Sufixo do ID:** as cinco falhas de 15/10 vieram do sufixo usado em uma ferramenta de escrita, e não das postagens em paralelo.
- **Limites:** o validador recusava corretamente, mas o motivo se perdia no caminho.
- **`message_attach_artifact` com sufixo:** não falhava. Criava uma pasta que não pertencia a thread nenhuma.

## O que foi entregue

- **Recusas com motivo:** código, regra, valor enviado e limite. Uma mensagem com 31 linhas informa o limite de 30.
- **Sufixo em escrita:** a resposta diz que é preciso o ID completo.
- **Trava esgotada:** informa o recurso ocupado e que dá para tentar de novo. Era o ponto que tinha ficado em aberto.
- **Anexos:** exigem uma thread existente e um nome sem pasta.
- **Erro inesperado:** continua sem detalhe interno.

## Decisões preservadas

- Os limites de mensagem não mudaram.
- A escrita continua exigindo o ID completo, como decidido em marc://$oportunidade-busca-mcp-de-thread-por-sufixo-de-id-1d4c0daa.

## Aceite

Há testes para cada limite e para nenhuma gravação em uma recusa. O Codex real recebeu o motivo e corrigiu a mensagem em cinco de cinco vezes. Na instalação do humano, as recusas por limite de linhas e por sufixo mostraram o motivo e não gravaram nada.
