# J6 — prova real do host remote

**Roteiro 2.1–2.7 concluído. Lista de defeitos do produto vazia nos casos executados.** O Copiar sem abrir uma TUI deixou o slot em escuta. Após o TTL, o slot voltou a `ended / released`, e o segundo Copiar abriu a mesma sessão em um host novo. Pedido marc://#msg_03faa989ce3d427d9a e entrega final marc://#msg_220684e38b8144c4a2.

Usei o build local atual e o Codex instalado, **0.174.0**. O daemon e o Git Bash receberam o PATH do usuário. A TUI abriu pela linha real do Copiar, com `codex` resolvido pelo PATH do Git Bash. O daemon, a workspace, a configuração do Codex e o navegador da prova ficaram isolados. O Playwright CLI e a ConPTY operaram sem janela. A página de prova manteve o comando copiado em memória, sem acessar o clipboard do Windows.

| Passo | Resultado | Evidência |
| --- | --- | --- |
| 2.1 — remote ligado e Copiar sem colar | A UI salvou `copyMode: remote` com HTTP 200. Antes de abrir qualquer TUI, a geração 1 ficou em `listening_hosted`. Depois do TTL, o processo saiu e o slot foi observado em `ended / released`, com Copiar disponível. | Capturas 01–04. Observação 368,1 s após a criação do processo, com a varredura de produção. |
| 2.2 — Copiar novamente e abrir | O Copiar devolveu a mesma linha e sessão. Ela abriu no Git Bash, conectada à geração 2 com outro PID. O menu mostrou `listening`. | Capturas 05–06. |
| 2.3 — menção ociosa | A menção iniciou um turno na sessão hospedada e recebeu uma resposta na thread. Nenhum card exigiu aprovação. | Captura 07. Rollout às 18:51:09.599 UTC. |
| 2.4 — menção ocupada | A tarefa de texto já rodava quando a menção foi publicada às 18:52:12.017 UTC. API com `busy: true` e `listening: true`; menu `busy`. O registro transitório `starting` foi consumido pela fila e não pediu ação humana. | Captura 08. |
| 2.5 — Copiar ainda ocupada | O botão copiou novamente a mesma linha, com a geração 2 e o slot ocupado. A tarefa terminou às 18:56:35.561 UTC e o turno da menção começou às 18:56:35.577 UTC. A resposta foi publicada. | Capturas 09–10 e eventos do rollout. |
| 2.6 — fechar e aguardar | Só a TUI de prova foi fechada. O host continuou em escuta durante a tolerância e depois saiu naturalmente. O slot voltou a `ended / released`. | Capturas 11–12. Observação 331,2 s após fechar a TUI. |
| 2.7 — menção depois do desligamento | A menção de 19:03:06.121 UTC abriu um novo turno automaticamente. O turno respondeu e terminou às 19:03:47.231 UTC, sem novo Approve. | Capturas 13–14 e rollout. |

Os dois desligamentos observados vieram do TTL normal de cinco minutos e da varredura periódica de 60 segundos. Nenhum relógio foi antecipado e nenhum host foi desligado manualmente para produzir esses resultados. Os intervalos da tabela medem até a observação, sem estimar o instante exato da saída.

No passo 2.7, o painel mostrou o estado `running` em **Waiting for you**, sem botão de aprovação. O App Server desse turno foi avulso e o registro permaneceu na geração 2, já desligada. O roteiro solicita a entrega depois do TTL. O desenho da F5 manda a menção seguir a regra normal nessa condição e o switch escolhe a forma de abrir pelo Copiar. A criação de um novo host pela cópia está comprovada no passo 2.2.

O primeiro Copiar demorou mais que o prazo inicial de oito segundos do observador do clipboard. A requisição seguiu em andamento e entregou a linha, que recuperei do mesmo clique sem refazê-lo. Isso só afetou o observador de teste. O rollout também registrou seis chamadas do próprio Codex de prova com seleção explícita de PowerShell, apesar da regra de Bash da workspace. Esse foi um desvio de condução. O controlador usou context-mode e Bash/Python.

A telemetria dos rollouts registrou 2.527.458 tokens de entrada, 2.336.256 deles em cache, e 11.403 de saída. O total exclui a sessão controladora. Esta foi uma prova operacional do build existente.

As 29 capturas preservam o switch e os pares de menu e painel. O navegador nomeado, os processos de prova e o daemon temporário foram encerrados. O socket próprio foi removido. As duas raízes temporárias foram removidas após a conferência dos caminhos. Os hashes de configuração humana e de build conferidos permaneceram iguais.
