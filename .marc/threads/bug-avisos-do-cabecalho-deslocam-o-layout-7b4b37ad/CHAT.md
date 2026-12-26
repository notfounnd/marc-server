# Bug: avisos do cabeçalho deslocam o layout

Thread: `bug-avisos-do-cabecalho-deslocam-o-layout-7b4b37ad`
Created: `2026-12-12T03:41:56.683Z`

<!-- marc-message
id: msg_dda437e49a9c47e1b5
threadId: bug-avisos-do-cabecalho-deslocam-o-layout-7b4b37ad
timestamp: 2026-12-12T03:42:10.631Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/plano-avisos-cabecalho.md
-->

O humano notou que os avisos "Closed" e "Index rebuilding" empurram o conteúdo da thread para baixo. Os dois entram empilhados embaixo do "Synced", e o cabeçalho cresce. O rebuild aparece e some, então a tela sobe e desce.

Forma escolhida pelo humano a partir da maquete (https://claude.ai/artifact/GSVFM9sBLpaZyek91pP8bM):
- o próprio chip do "Synced" mostra "Index rebuilding" durante o rebuild e depois volta ao horário;
- "Closed" vai para a linha acima do título, com o ícone atual;
- a coluna da direita mantém sempre a mesma altura.

O disparo indevido do rebuild ao salvar a política fica na thread da F5. Esta tarefa será despachada depois da revisão da J13, pela regra de um dev por vez.

<!-- /marc-message -->
