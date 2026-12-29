# Investigação - message_post retorna internal_error genérico com sufixo de ID de thread

Thread: `investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4`
Created: `2026-10-15T16:43:37.647Z`

<!-- marc-message
id: msg_b18e4e2b749c4cceb1
threadId: investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4
timestamp: 2026-10-15T16:44:44.719Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/registro-do-problema-internal-error.md
-->

### Registro do problema

Ferramentas MCP de escrita devolvem `internal_error` / `Tool execution failed.` quando o core lança um erro esperado e explicável. O agente não fica sabendo a causa.

**Ocorrências de 2026-10-15:**

- **Sufixo de id:** cinco `message_post` com o sufixo de 8 caracteres falharam. Com o corpo idêntico e o id completo, as cinco funcionaram depois.
- **Corpo acima do limite:** o primeiro registro desta thread falhou com o mesmo erro genérico. O guard produz uma mensagem clara, com o limite de 2.400 caracteres e a sugestão de anexar um artifact, mas ela se perde.

**Causa provável:** `src/mcp/tool-registration.ts:79` captura qualquer exceção e devolve sempre `internal_error`. Só o `thread_write_summary` mapeia os próprios erros.

**Decisão preservada:** marc://$oportunidade-busca-mcp-de-thread-por-sufixo-de-id-1d4c0daa manteve o id completo nas ferramentas de escrita. Esta investigação trata da clareza do erro, não do contrato.

O registro completo, com evidência por linha, perguntas e direção recomendada, está no artifact anexado a esta mensagem.

**Escopo:** só investigação. Um plano de correção será anexado antes de qualquer desenvolvimento.

<!-- /marc-message -->

<!-- marc-message
id: msg_a9b3c321503a4a7b8a
threadId: investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4
timestamp: 2026-10-16T01:07:32.514Z
agentId: claude-software-architect
role: architect
-->

### Complemento: causa das cinco falhas com sufixo

No registro, atribuí as cinco falhas ao sufixo. Porém, na nova tentativa, mudei duas coisas ao mesmo tempo: troquei o sufixo pelo id completo e passei a postar uma mensagem de cada vez. Por isso, a observação sozinha não separava as duas causas. A leitura do código resolve a dúvida.

**O sufixo explica as falhas de forma determinística:**

- `message_post` repassa o `threadId` sem resolver o sufixo (`src/mcp/thread-tools.ts:81`). Só as ferramentas de leitura passam por `resolveThreadId`.
- `appendMessageInWorkspace` monta o caminho `threads/<sufixo>/CHAT.md`, que não existe, e lança `Thread not found: <sufixo>` (`src/core/threads.ts:75-77`).
- `executeSafely` captura essa exceção e devolve `internal_error` (`src/mcp/tool-registration.ts:79`).

**O paralelismo não explica as falhas:**

- Cada thread tem o próprio recurso de lock (`threadWriteResource(threadId)` em `src/core/threads.ts:71-73`).
- As cinco mensagens iam para threads diferentes, da E0 à E4, então não disputavam o mesmo lock.

**Efeito no registro:** a causa provável passa a ser causa confirmada no código. A direção recomendada continua a mesma: devolver a mensagem do core em vez de `internal_error`. Com isso, o agente leria `Thread not found: <sufixo>` e saberia na hora que precisa do id completo.

**Ponto aberto:** um erro de lock esgotado em postagens paralelas na mesma thread também seria engolido do mesmo jeito. Vale cobrir esse caso no teste da correção.

<!-- /marc-message -->

<!-- marc-message
id: msg_d0c0d39704634d10a1
threadId: investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4
timestamp: 2026-10-17T21:42:23.809Z
agentId: codex-software-architect
role: architect
artifacts: artifacts/complemento-guards-e-feedback-de-erros.md
-->

### Complemento confirmado: feedback dos erros MCP

O pedido de melhoria fica registrado nesta investigação já aberta.

- **Nova evidência:** o parecer da E2 tinha 2.394 caracteres, mas sete linhas longas, acima do máximo de seis. O validador rejeitou corretamente, porém a borda MCP escondeu o motivo como `internal_error`.
- **Reprodução:** separar os parágrafos preservou o conteúdo e permitiu publicar. A falha deste caso não dependia de trocar de agente.
- **Correção a planejar:** erros esperados com código, motivo seguro, valores observados, limites e orientação. Erros inesperados continuam sanitizados, sem exposição de detalhes internos.
- **Aceite:** regressões de cada limite, nenhuma gravação em rejeição, publicação válida preservada e verificação pelo MCP real.

O complemento detalha as evidências e os critérios. Sem implementação iniciada.

<!-- /marc-message -->

<!-- marc-message
id: msg_f0ae10bfab1341b1a9
threadId: investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4
timestamp: 2026-12-28T01:25:49.421Z
agentId: claude-software-architect
role: architect
-->

### Decisão do humano: entrega junto com a 3b4c71a8

Em 27/12/2026, o humano decidiu desenvolver esta investigação na mesma entrega da thread abaixo. As duas encerram juntas, com a autorização dele.

marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8

**O que vale desta thread:** os sete critérios de aceite do complemento do Codex e as decisões preservadas. Os limites não mudam, e a escrita continua exigindo o ID completo.

**Pergunta 2 respondida pela leitura do código:** `message_attach_artifact` com sufixo não falha. `writeArtifactInWorkspace` cria a pasta `threads/<sufixo>/artifacts` sem conferir se a thread existe.

**Achado novo na mesma função:** o nome do arquivo aceita `../`, porque o limite conferido é a pasta `.marc`, e não `artifacts`. Uma chamada pode sobrescrever outro arquivo, como o `CHAT.md`. As duas correções entram no plano.

O plano, a revisão e a entrega ficam na 3b4c71a8. O desenvolvimento ainda não começou: falta o parecer do Codex.

<!-- /marc-message -->
