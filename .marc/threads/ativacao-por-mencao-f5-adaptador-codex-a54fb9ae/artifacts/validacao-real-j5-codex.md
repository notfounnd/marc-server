# J5 — prova real de reabertura da escuta

**Quatro casos aprovados. Lista de defeitos do produto vazia no roteiro.** A falha R2-F1 da J4 não se repetiu nas duas reaberturas. Pedido marc://#msg_9138d5b14d4e4f33b4 e entrega marc://#msg_f7bce8f2d44d474a84. A execução confirma a J5 no cliente instalado nesta máquina. O aceite humano continua separado.

## Ambiente e prova da skill

Usei o build local atual e o `codex-cli 0.174.0` já instalado. O mesmo PATH do usuário, reconstruído das entradas de máquina e de usuário do Windows, foi fornecido ao daemon e ao Git Bash. O Bash resolveu `codex` por `/c/Users/junior/AppData/Local/Author Software/nvm/.nodejs/codex`. A linha veio do botão **Copiar** no Playwright CLI e foi colada sem alteração nas três aberturas, com o mesmo UUID nativo `01a2416b-b2d9-76f1-b0c3-1a9244b22c3b`. O primeiro turno supervisionado foi aprovado pela UI, publicou pelo mARC e terminou em `ended`.

A workspace privada começou sem uma skill copiada. O `initWorkspace` e o `applyWorkspaceRecommendations` do build geraram `.agents/skills/marc-ops/SKILL.md`. A comparação do arquivo inteiro com `WORKSPACE_SKILL` de `dist/core/marc-ops-skill.js` foi idêntica. O arquivo continha **Listening state** com a regra de confirmar um auxiliar vivo pelas ferramentas da sessão atual e recomeçar por `enroll` quando ele não aparece. SHA-256 `0fe91bca03d7cfc496dd244dea11b640ad7a2336ba3526b49fc6baf3088067de`. O hash permaneceu igual depois dos turnos.

O teste usou um daemon privado, um diretório de configuração isolado, Git Bash por ConPTY sem janela e um navegador Playwright CLI sem janela. O botão Copiar escreveu somente no clipboard simulado da página. Desativei a busca de atualização no arquivo de configuração isolado por causa do incidente anterior. A configuração humana ficou fora desse ajuste.

## Roteiro e evidência

| Passo | Resultado observado | Capturas |
| --- | --- | --- |
| 1. Copiar no-daemon no projeto e digitar “escute a thread” | Novo `enroll`, `confirm` e `arm` nos rollouts. `validity` presente nas respostas. API `listening: true`, `reason: listening_delegated`; menu `architect · listening`. | 00 a 02 |
| 2. Fechar e colar a mesma linha fora do projeto | O primeiro Job ficou com zero processos e a API mudou para `ended / host_gone`. Após “escute a thread”, a retomada fez um novo `enroll`, `confirm` e `arm`. O daemon e o menu voltaram a `listening`, sem card. | 03 e 04 |
| 3. Fechar e repetir dentro do projeto | A segunda TUI ficou com zero processos e novamente houve `ended / host_gone`. A terceira TUI refez o fluxo com o mesmo pedido e confirmou `listening: true`, sem card. | 05 e 06 |
| 4. Mencionar o principal ocioso depois da reabertura | A menção de teste `msg_065c1b56ebec4387b2`, de 2026-12-04T14:26:51.339Z, abriu e concluiu um turno no mesmo rollout sem nova entrada na TUI. O ID da menção consta nos novos eventos e houve uma publicação do arquiteto na thread de prova. Depois, a API voltou a `listening: true` e o painel ficou sem card de supervisor. | 07 |

Em cada uma das três aberturas, houve um único pedido de terminal no rollout do passo, “escute a thread”. Nenhum pedido incluiu o comando de espera ou autorização explícita. O rollout foi filtrado a partir de cada submissão para verificar chamadas novas. As capturas correspondem ao estado observado pela API. Entre os passos, o fechamento do Job encerrou apenas a TUI e seus processos da prova.

## Limpeza e limite da execução

As três TUIs ficaram com zero processos em seus Jobs. O navegador nomeado, o serviço ConPTY e o daemon privado foram fechados, os PIDs registrados ficaram inativos e as duas raízes temporárias foram removidas. Os oito hashes de configuração e build que comparei permaneceram iguais. Nenhum arquivo de produto foi editado.

O controlador executou a prova com context-mode e sem comandos PowerShell. O próprio Codex de prova selecionou PowerShell em chamadas de ferramenta durante os turnos. O filtro dos rollouts encontrou 21 chamadas com seleção explícita, apesar da regra de Bash incluída na workspace temporária. Essa é uma falha de conformidade da execução que não altera o resultado funcional observado da J5.

Contadores agregados dos rollouts de prova, incluindo os auxiliares, registraram 6.092.262 tokens de entrada, com 5.814.528 em cache, e 9.701 tokens de saída. Esses contadores não incluem a sessão controladora. Esta foi uma validação operacional da J5. A suíte de desenvolvimento e os cenários remote não foram repetidos.
