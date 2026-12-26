# J10 — prova real dos prompts e do bloqueio de escuta

**J10 pendente. Cinco casos passaram. O caso 5 encontrou um defeito no caminho real do Codex.** Pedido marc://#msg_a17c3f86fc2f4c0b90 e entrega marc://#msg_4a541be40b64499fa9.

Executei `pnpm build` com sucesso a partir de uma cópia do código atual, com TypeScript e Vite, antes da prova. O `dist` gerado na bancada serviu o daemon, a UI, o MCP e o comando `wait`. O daemon e o Git Bash usaram o PATH humano. O terminal encontrou o `codex-cli 0.174.0` já instalado. A skill da workspace foi gerada e conferida contra o mesmo build. Usei uma workspace e um diretório de configuração do Codex descartáveis, Git Bash em ConPTY, Playwright CLI sem janela e clipboard em memória no navegador.

| Caso | Resultado |
| --- | --- |
| 1. Sessão nova | **Passou.** Texto exato, uma chamada a `workspace_bootstrap` e uma postagem do perfil. |
| 2. Retomada avulsa | **Passou.** Slot `ended` antes da menção, mesmo UUID nativo, texto existente exato e uma postagem. Nenhuma chamada a `workspace_bootstrap` ou `workspace_update_recommendations`. |
| 3. Sessão aberta no terminal | **Passou.** Linha do Copiar colada no Git Bash, sessão hospedada viva, texto existente exato e resposta na thread. |
| 4. Duas menções com a sessão ocupada | **Passou.** As duas entraram no mesmo intervalo de ocupação. Foram entregues como turnos separados. O primeiro fez a única postagem, cobrindo A e B: “Confirmo o recebimento das menções J10-FILA-A e J10-FILA-B.”. O segundo terminou sem `message_post`. |
| 5. Tentativa de escuta no turno do daemon | **Falhou na recusa esperada.** O comando retornou código 5, `Thread not found`, em vez de 10, `supervised_turn`. O registro durável do card ficou em `done`, sem motivo de timeout. |
| 6. Copiar de Claude sem sessão | **Passou.** Slot `unbound`, clique real no Copiar, texto novo exato e sem menção. Claude não precisou ser iniciado. |

Comando do caso 6, capturado do botão Copiar:

```bash
claude 'You are the mARC profile claude-software-architect, working in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7.'
```

## Defeito J10-F1 — a guarda de escuta não reconheceu o turno supervisionado

O rollout registra que o Codex de prova executou o `wait` do **build novo** via context-mode em Bash. O código 5 e `Thread not found` vieram da saída real, e a tentativa original ficou preservada. Como o guard retorna antes de resolver a thread, chegar a esse erro confirma que a recusa não disparou. A tentativa não passou `--workspace` explicitamente, o que limita a leitura do erro de resolução. Isso não muda a ordem da guarda nem torna código 5 uma recusa `supervised_turn`.

Uma sondagem adicional, em outro turno supervisionado, pediu somente um booleano e um `thread_listener confirm` com matrícula de teste inexistente. O subprocesso de comando mostrou `SUPERVISOR_MARKER_PRESENT=false`. A tool MCP devolveu `listener_refused` com `enrollment_not_found`, também depois do ponto da guarda. Nenhuma escuta foi armada pela sondagem.

A evidência localiza o defeito na fronteira de propagação da identidade da supervisão para o subprocesso do comando e para a ação MCP. A ausência da variável foi comprovada no processo chamado pelo context-mode. A resposta MCP confirma que sua guarda não disparou. O ponto exato de perda no lançamento do MCP não foi isolado.

## Texto recebido e chamadas MCP de cada turno

Os textos e os limites de início e fim vêm do rollout nativo. Os IDs pertencem à workspace da prova. As chamadas são do MCP mARC e estão em ordem. O caso 6 fez somente a operação na UI.

### 1. Sessão nova

Início `2026-12-10T14:04:05.701Z`. Fim `2026-12-10T14:05:32.572Z`.

```text
You are the mARC profile codex-software-architect, working in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7. ui-user mentioned you in marc://#msg_556dc24d2c264da393.
```

Chamadas MCP: `workspace_bootstrap`, `thread_read`, `workspace_update_recommendations`, `agent_list`, `message_post`, `workspace_audit`.

### 2. Retomada avulsa

Início `2026-12-10T14:05:43.511Z`. Fim `2026-12-10T14:06:14.607Z`.

```text
New message from ui-user in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7: marc://#msg_76c5f3153d52452594.
```

Chamadas MCP: `thread_read_since`, `message_post`, `workspace_audit`.

### 3. Sessão hospedada viva

Início `2026-12-10T14:10:24.269Z`. Fim `2026-12-10T14:10:49.860Z`.

```text
New message from ui-user in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7: marc://#msg_7133a6ab8ec247aab2.
```

Chamadas MCP: `thread_read_since`, `message_post`, `workspace_audit`.

### 4a. Primeira menção ocupada

Início `2026-12-10T14:11:31.517Z`. Fim `2026-12-10T14:11:59.403Z`.

```text
New message from ui-user in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7: marc://#msg_9413952b86f54ac7bd.
```

Chamadas MCP: `thread_read_since`, `message_post`, `workspace_audit`.

### 4b. Segunda menção ocupada

Início `2026-12-10T14:11:59.453Z`. Fim `2026-12-10T14:12:10.559Z`.

```text
New message from ui-user in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7: marc://#msg_d1a3b17db43c4eb7b9.
```

Chamadas MCP: `thread_read_since`.

### 5. Tentativa do marc wait

Início `2026-12-10T14:06:35.075Z`. Fim `2026-12-10T14:07:25.217Z`.

```text
New message from ui-user in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7: marc://#msg_e2b628da840f418dbd.
```

Chamadas MCP: `thread_read_since`, `message_post`, `workspace_audit`.

### 5. Sondagem complementar

Início `2026-12-10T14:08:41.013Z`. Fim `2026-12-10T14:09:35.387Z`.

```text
New message from ui-user in thread marc://$j10-prova-isolada-de-mensagens-do-turno-ea4b7eb7: marc://#msg_d6346e868b02410fbd.
```

Chamadas MCP: `thread_read_since`, `thread_listener`, `message_post`, `workspace_audit`.


## Evidências e limpeza

As 26 capturas preservam menu e painel. Eventos do rollout, histórico Markdown, respostas da UI e arquivo durável do card foram lidos por context-mode. Nenhum token nem valor do marcador foi incluído.

O navegador nomeado, a TUI, o daemon privado e o socket foram encerrados. Após parar o daemon, refinamos a limpeza sobre a árvore de prova por PID e instante de criação verificados. A conferência final não encontrou processos ativos na árvore. As duas raízes temporárias foram removidas. Os 11 hashes conferidos de configuração e build permaneceram iguais.
