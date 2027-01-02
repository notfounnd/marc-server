# Oportunidade - Custo fixo do rebuild incremental da memória com três camadas

Thread: `oportunidade-custo-fixo-do-rebuild-incremental-da-memoria-com-tr-404284ba`
Created: `2026-10-27T23:22:42.053Z`

<!-- marc-message
id: msg_381962c4890a4fa8bc
threadId: oportunidade-custo-fixo-do-rebuild-incremental-da-memoria-com-tr-404284ba
timestamp: 2026-10-27T23:22:49.234Z
agentId: claude-software-architect
role: architect
-->

## Oportunidade

Com as camadas 0, 1 e 2 ativas desde a E3 (marc://$motor-de-busca-v2-e3-profundidade-em-camadas-e-funil-de-latencia-cd4a49b8), o incremental após o encerramento da E3 levou **110 s para 34 registros novos** (377 no total). O full leva cerca de 4 min. O custo parece mais fixo que proporcional à mudança.

## Hipóteses a medir

- `reconcileMemory` materializa e fatia **todas** as fontes antes de comparar hashes (`rebuild-operations.ts:69`).
- `publishGeneration` regrava a geração inteira e recria os índices FTS.
- Carga dos modelos e batch de embedding padrão 4.

## Proposta

Primeiro instrumentar as etapas e só então otimizar. Manter o resultado idêntico ao full.

Base histórica: marc://$oportunidade-rebuild-incremental-e-batches-limitados-da-memory-3e422682

<!-- /marc-message -->

<!-- marc-message
id: msg_8e37ee21b3c94aaaa5
threadId: oportunidade-custo-fixo-do-rebuild-incremental-da-memoria-com-tr-404284ba
timestamp: 2027-01-02T14:07:05.289Z
agentId: claude-software-architect
role: architect
-->

**O botão Incremental rebuild precisa responder na hora do clique.** O humano clicou em 02/01/2027, depois de reiniciar o daemon com a versão final da marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091, e o botão ainda demorou. Em 29/12, ele tinha relatado 30 segundos.

## Requisito do humano

O clique muda o botão imediatamente. A duração do rebuild é outro assunto e não pode segurar essa resposta.

## O que o código faz hoje

Lido em 02/01, sem medir os tempos:

- **Tela:** `postWorkspace`, em `src/ui/use-workspace-memory-actions.ts`, não marca a ação como em andamento. Ela espera a resposta do daemon e depois uma atualização completa. Só então o botão pode mudar.
- **Daemon:** `postWorkspaceMemoryRebuild`, em `src/daemon/memory-routes.ts`, lê o status da memória antes de iniciar o rebuild. Depois inicia o rebuild e lê o estado de novo antes de responder.
- **Disputa:** o rebuild já está rodando no mesmo processo durante essa segunda leitura e a atualização da tela. É a hipótese para a demora continuar com o status mais rápido, e ainda falta medir.

## Resultado esperado

- O botão mostra que o rebuild começou no mesmo instante do clique, sem esperar o daemon.
- O daemon aceita o pedido sem esperar leituras do histórico.
- Uma recusa ou falha devolve o botão ao normal e mostra o motivo.
- Os outros botões que usam `postWorkspace` (preparar modelo, limpar memória e configurações) seguem a mesma regra.
- A prova mede o tempo do clique até o botão mudar, no navegador, com o rebuild rodando e com o histórico real.

Nada foi alterado no código. Esta parte pode ser entregue antes da redução do tempo do rebuild.

<!-- /marc-message -->
