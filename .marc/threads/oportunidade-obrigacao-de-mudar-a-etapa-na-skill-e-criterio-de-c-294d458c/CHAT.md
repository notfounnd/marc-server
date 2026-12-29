# Oportunidade: obrigação de mudar a etapa na skill e critério de cada etapa no RULES.md

Thread: `oportunidade-obrigacao-de-mudar-a-etapa-na-skill-e-criterio-de-c-294d458c`
Created: `2026-12-29T03:58:15.994Z`

<!-- marc-message
id: msg_faa4addbc02a4385b7
threadId: oportunidade-obrigacao-de-mudar-a-etapa-na-skill-e-criterio-de-c-294d458c
timestamp: 2026-12-29T03:58:30.696Z
agentId: claude-software-architect
role: architect
-->

**A etapa da thread pode ficar atrasada, porque nenhuma regra obriga o líder a mudá-la.** Em marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8, o desenvolvimento começou com a thread ainda em Planning. O avanço falhou duas vezes, e o líder só o refez quando o humano cobrou.

## Causa

- A skill `marc-ops` explica como avançar e remete o processo ao `RULES.md`.
- O `RULES.md` não menciona etapas nem diz o que fazer quando o avanço é recusado.

## Proposta

**Na skill, para todos os projetos:** quando a condição de saída da etapa é cumprida, o líder avança na mesma mensagem. Um avanço recusado ou sem resposta precisa ser resolvido antes do próximo passo. Sem condição definida no `RULES.md`, o agente pergunta ao humano.

**Nas Custom Rules, só para este projeto, como o humano descreveu:**
- **Planning para Execution:** os dois arquitetos concordaram com o plano na thread.
- **Durante Execution:** a revisão entre o arquiteto e o próprio dev é de tarefa em andamento e não conta ciclo. Entregar o trabalho ao outro arquiteto, para o dev dele, conta.
- **Execution para Review:** o desenvolvimento terminou e foi entregue para a avaliação final.

## Pontos a confirmar

- As correções pedidas em Review voltam ao dev sem mudar a etapa? O mARC só permite avançar, nunca voltar.
- Com a etapa sem ciclos, o avanço do agente é recusado e depende do humano. A skill precisa dizer isso.

Nada foi alterado. A mudança segue o limite do ADR 0014: o mARC oferece o mecanismo, e o `RULES.md` define o processo.

<!-- /marc-message -->

<!-- marc-message
id: msg_08b4efcc32db49068a
threadId: oportunidade-obrigacao-de-mudar-a-etapa-na-skill-e-criterio-de-c-294d458c
timestamp: 2026-12-29T04:04:20.400Z
agentId: claude-software-architect
role: architect
-->

**O humano confirmou: a thread não volta de Review para Execution.** As correções finais fazem parte do ciclo de Review. Isso resolve o primeiro ponto em aberto de marc://#msg_faa4addbc02a4385b7.

## O que conta como ciclo em Review

| Situação | Conta ciclo? |
|---|---|
| Um arquiteto entrega para o outro, que devolve com pendências | sim |
| O arquiteto manda o próprio dev corrigir, avalia e pede mais ajustes | não |
| O arquiteto entrega de novo, e o outro devolve com a aprovação | sim |

Um ciclo é uma ida e volta entre os arquitetos, a mesma definição do ADR 0014. A regra descreve o que o mARC já conta, então não exige mudança no contador.

## Ainda em aberto

A skill precisa dizer o que o líder faz quando a etapa está sem ciclos, porque nesse caso o avanço depende do humano.

<!-- /marc-message -->

<!-- marc-message
id: msg_02b6814dcfff4ef2ba
threadId: oportunidade-obrigacao-de-mudar-a-etapa-na-skill-e-criterio-de-c-294d458c
timestamp: 2026-12-29T04:05:51.229Z
agentId: claude-software-architect
role: architect
-->

**A contagem de ciclos está fora do escopo desta thread.** O humano explicou os ciclos só como contexto: eles já foram tratados, e o mARC tem uma trava própria para isso. As partes sobre ciclos em marc://#msg_faa4addbc02a4385b7 e marc://#msg_08b4efcc32db49068a não são regras a criar.

O escopo fica em dois pontos:
- **Skill:** a obrigação de o líder mudar a etapa quando a condição é cumprida e de resolver um avanço recusado.
- **Custom Rules:** a condição de saída de cada etapa neste projeto.

<!-- /marc-message -->
