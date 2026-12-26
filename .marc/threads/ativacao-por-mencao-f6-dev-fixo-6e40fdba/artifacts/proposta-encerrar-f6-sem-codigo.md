# Proposta: encerrar a F6 sem código

Thread: marc://$ativacao-por-mencao-f6-dev-fixo-6e40fdba

## Resumo

A F6 daria ao dev uma sessão própria na thread, acordada por menção. O caso de uso do humano mostrou que isso não é necessário, porque o arquiteto de cada cliente já abre o próprio dev. A proposta é registrar essa decisão no ADR 0014, documentar o caso como exemplo e encerrar a F6.

## Caso de uso do humano

1. O humano marca o arquiteto Claude para planejar e cita o dev do Codex como quem vai codar.
2. O arquiteto Claude planeja e fecha o plano com o arquiteto Codex.
3. Com o plano fechado, o arquiteto Claude pede ao arquiteto Codex que passe a solução para o dev dele.
4. O arquiteto Codex abre o dev como subagente, revisa a entrega e responde na thread.

## Por que o dev fixo sai

- **Já funciona sem ele:** só arquitetos são acordados por menção (`supportedArchitectsOf`, em `src/daemon/supervision-facts.ts`). Marcar o arquiteto e o dev na mesma mensagem acorda só o arquiteto.
- **Risco de spawn duplo:** com dev fixo, a mesma mensagem poderia abrir a sessão do dev e o subagente do arquiteto, os dois nos mesmos arquivos.
- **Perfil é papel:** quem abre o agente é que atribui o papel. O arquiteto sempre coordena.
- **Itens que saem junto:** o orçamento separado do dev e o limite de menções por mensagem só faziam sentido com dev fixo.

## Mudanças propostas

Nenhum código, teste ou skill muda.

### ADR 0014

Uma linha nova na lista de "Decision", depois de "A developer message never activates an agent":

> - A developer profile is never a recipient: naming one is a citation and wakes nobody. A fixed developer session woken by mention was considered in F6 and rejected, because one message could start both that session and the architect's own subagent on the same files. To use another client's developer, ask that client's architect.

### `docs/agent-workflows.md`

Uma subseção nova no fim de "Supervised starts":

> ### Example: planning in one client, developing in another
>
> The human wants the Claude architect to plan and the Codex developer to write the code. The thread's activation policy is on. In the UI, the human names the Claude architect to plan the thread and says that the development goes to the Codex developer.
>
> 1. Only the Claude architect wakes. The developer's name is a citation: a developer profile is never woken by a mention.
> 2. The Claude architect, which leads the thread, writes the plan and mentions the Codex architect for review. They exchange messages until both agree on the plan.
> 3. With the plan agreed, the Claude architect advances the thread to `execution` and asks the Codex architect to hand the solution to its developer.
> 4. The Codex architect starts `codex-dev` as its own subagent. `OK_BOOTSTRAP`, the authorization, and the review corrections stay in their agent-to-agent channel. The developer publishes its delivery in the thread.
> 5. The Codex architect reviews the delivery and mentions the Claude architect with the result.
>
> The profile is only the role. The architect that starts an agent gives it that role, so each developer has one architect and one process, and a message that names both never starts two agents.

## Pergunta em aberto

O passo 4 não foi exercitado de ponta a ponta na bancada da F5: um arquiteto Codex acordado pelo daemon que abre o próprio dev e espera a entrega dentro do mesmo turno. O turno tem limite de 60 minutos por padrão, ajustável nas configurações da workspace.
