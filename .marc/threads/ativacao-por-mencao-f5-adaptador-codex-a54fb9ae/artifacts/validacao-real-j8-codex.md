# J8 — prova real dos prompts de menção

**Os quatro casos passaram. Lista de defeitos do produto vazia no roteiro.** Pedido marc://#msg_1b5f3f2f17394afcba e entrega marc://#msg_8f8d7a78adbf47f8bd. A prova usou o build local e o `codex-cli 0.174.0` encontrado pelo PATH do usuário, o mesmo fornecido ao daemon e ao Git Bash. Não houve instalação nem fixação de versão. O daemon, o CODEX_HOME e a workspace eram descartáveis, com a skill gerada pelo build. O navegador do Playwright CLI e o Git Bash em ConPTY operaram sem janela. A página interceptou o Copiar em memória, sem tocar o clipboard do Windows.

| Caso | Resultado verificado |
| --- | --- |
| 1. Sessão nova | O primeiro Approve abriu um turno com o prompt completo, chamou `workspace_bootstrap` e publicou uma resposta. |
| 2. Retomada avulsa | A menção chegou com o slot em `ended`. O mesmo UUID recebeu `New mention for…`, leu a partir do cursor e respondeu sem chamar `workspace_bootstrap`. |
| 3. Sessão hospedada viva | A linha literal do Copiar abriu a mesma sessão em Git Bash, com o remote ligado e o daemon em `listening_hosted`. O aviso curto iniciou um turno, que publicou a resposta sem chamar `workspace_bootstrap`. |
| 4. Duas menções com a TUI ocupada | As duas menções foram publicadas às 2026-12-07T01:08:06.271Z e 2026-12-07T01:08:06.415Z, durante a mesma tarefa de texto. Cada aviso gerou um turno próprio. O primeiro publicou uma confirmação para A e B. O segundo leu a thread, reconheceu a resposta e encerrou sem nova publicação. |

A contagem também foi conferida no `CHAT.md` da prova. Depois das duas menções ocupadas houve uma única mensagem do perfil, `msg_4e66d7350bbc4e3e81`: “Recebi as menções J8-FILA-A e J8-FILA-B.”. O rollout do segundo turno registra somente `thread_read_since`, com resposta final local indicando que a menção já estava confirmada. Os quatro casos preservaram o mesmo UUID nativo. As 21 capturas incluem o switch e os pares de menu e painel.

## Texto recebido e chamadas MCP por turno

Os avisos abaixo vêm do rollout real e estão delimitados pelos eventos de início e fim do turno. Os registros de MCP foram extraídos das chamadas. Os IDs no texto pertencem à workspace descartável.

### 1. Sessão nova

Início `2026-12-07T01:04:21.665Z`. Fim `2026-12-07T01:05:34.262Z`. Turno `01a24e07-c1b8-7632-9c7e-2e1d35b57f0e`.

```text
You are the mARC profile codex-software-architect, woken by a mention from ui-user in message msg_537415f024b640f7b5 of thread marc://$j8-prova-isolada-dos-prompts-de-mencao-7146ffa0. Call workspace_bootstrap first, then act under the workspace rules. You have no stored cursor, so read the whole thread with thread_read. This daemon turn has a time limit that ends at 2026-12-07T02:04:17.878Z. Post your progress with message_post before any long piece of work. This daemon turn is one-shot: do not arm marc wait during it, and stop before 2026-12-07T02:04:17.878Z. If the human later resumes this session, these limits no longer apply: follow the human.
```

Chamadas MCP do mARC em ordem: `workspace_bootstrap`, `thread_read`, `workspace_update_recommendations`, `message_post`, `workspace_audit`.

Resposta local final: “Menção J8-NOVA recebida e confirmada na thread pela mensagem msg_0c29d634962d4a878d. Bootstrap concluído e thread lida integralmente.”

### 2. Retomada avulsa

Início `2026-12-07T01:05:45.464Z`. Fim `2026-12-07T01:06:18.405Z`. Turno `01a24e09-0be7-7992-b4f9-3adafc21efc3`.

```text
New mention for codex-software-architect from ui-user in message msg_0637b586cef542b79a of thread marc://$j8-prova-isolada-dos-prompts-de-mencao-7146ffa0. Read the thread after message msg_0c29d634962d4a878d with thread_read_since and act on it; if your reply to this mention is already in the thread, end the turn without posting. This turn ends at 2026-12-07T02:05:43.132Z: post your progress with message_post before any long piece of work, do not arm marc wait, and stop before the deadline. These limits end with this turn.
```

Chamadas MCP do mARC em ordem: `thread_read_since`, `workspace_update_recommendations`, `message_post`, `workspace_audit`.

Resposta local final: “Menção J8-RETOMADA confirmada na thread pela mensagem msg_ba82b9fc52ce46dcbd, após leitura incremental e verificação de ausência de resposta anterior.”

### 3. Sessão hospedada viva

Início `2026-12-07T01:07:25.458Z`. Fim `2026-12-07T01:07:54.860Z`. Turno `01a24e0a-926d-7af3-8fb7-f47db122e79d`.

```text
New mention for codex-software-architect from ui-user in message msg_3bc0574f3a704975b3 of thread marc://$j8-prova-isolada-dos-prompts-de-mencao-7146ffa0. Read the thread after message msg_ba82b9fc52ce46dcbd with thread_read_since and act on it; if your reply to this mention is already in the thread, end the turn without posting. This turn ends at 2026-12-07T02:07:25.320Z: post your progress with message_post before any long piece of work, do not arm marc wait, and stop before the deadline. These limits end with this turn.
```

Chamadas MCP do mARC em ordem: `thread_read_since`, `workspace_update_recommendations`, `message_post`, `workspace_audit`.

Resposta local final: “Menção J8-REMOTA confirmada na thread pela mensagem msg_fa55d18cb93340528a.”

### 4a. Primeiro turno da fila

Início `2026-12-07T01:08:40.697Z`. Fim `2026-12-07T01:09:14.421Z`. Turno `01a24e0b-b872-7670-a65a-d64161cd48fb`.

```text
New mention for codex-software-architect from ui-user in message msg_8cd1d85ea92b4d1484 of thread marc://$j8-prova-isolada-dos-prompts-de-mencao-7146ffa0. Read the thread after message msg_fa55d18cb93340528a with thread_read_since and act on it; if your reply to this mention is already in the thread, end the turn without posting. This turn ends at 2026-12-07T02:08:06.321Z: post your progress with message_post before any long piece of work, do not arm marc wait, and stop before the deadline. These limits end with this turn.
```

Chamadas MCP do mARC em ordem: `thread_read_since`, `workspace_update_recommendations`, `message_post`, `workspace_audit`.

Resposta local final: “Menções J8-FILA-A e J8-FILA-B confirmadas na thread pela mensagem msg_4e66d7350bbc4e3e81.”

### 4b. Segundo turno da fila

Início `2026-12-07T01:09:14.440Z`. Fim `2026-12-07T01:09:23.116Z`. Turno `01a24e0c-3c41-7772-b3b2-a13ad47bd618`.

```text
New mention for codex-software-architect from ui-user in message msg_b76558e006f14f948c of thread marc://$j8-prova-isolada-dos-prompts-de-mencao-7146ffa0. Read the thread after message msg_fa55d18cb93340528a with thread_read_since and act on it; if your reply to this mention is already in the thread, end the turn without posting. This turn ends at 2026-12-07T02:08:06.524Z: post your progress with message_post before any long piece of work, do not arm marc wait, and stop before the deadline. These limits end with this turn.
```

Chamadas MCP do mARC em ordem: `thread_read_since`.

Resposta local final: “J8-FILA-B já foi confirmada na mensagem msg_4e66d7350bbc4e3e81. Nenhuma nova postagem realizada.”


## Limpeza e limites

O controlador usou context-mode e a prova foi realizada sem edição de arquivos do produto. O próprio Codex escolheu PowerShell em duas chamadas do primeiro turno, apesar da regra de Bash da workspace. Essa foi uma falha de condução e está separada dos resultados da J8. Nos turnos de retomada e entrega hospedada, `workspace_update_recommendations` ainda apareceu apesar da ausência de bootstrap. O segundo turno da fila nem sequer chamou essa ferramenta.

A TUI de prova saiu com zero processos no seu Job, o navegador nomeado fechou e o daemon privado foi parado. A primeira conferência após parar o daemon ainda encontrou 30 PIDs ativos na árvore rastreada. A limpeza lidou apenas com os processos de prova por PID e instante de criação verificados. A conferência final encontrou zero PIDs ativos nessa árvore. O socket e as duas raízes temporárias foram removidos. Os 10 hashes conferidos de configuração humana e build permaneceram iguais. Esta foi a prova operacional do build existente.
