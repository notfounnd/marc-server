# J11 — prova real do marcador do supervisor

**Os cinco casos passaram. Lista de defeitos do produto vazia.** A prova cobre a correção do J10-F1 descrita em marc://#msg_9c051be955ff4da7b0 e a entrega marc://#msg_27b7b06db8254d22b4.

Gerei o build antes da prova com `pnpm build` em uma cópia isolada do código atual. O daemon, o servidor MCP, o comando `wait` e a UI vieram desse mesmo build. Usei o `codex-cli 0.174.0` resolvido pelo PATH humano, fornecido ao daemon e ao Git Bash. A workspace, o diretório de configuração do Codex, o daemon e o navegador eram descartáveis. Git Bash em ConPTY e Playwright CLI funcionaram sem janela. O Copiar foi interceptado em memória no navegador de prova.

| Caso | Resultado verificado |
| --- | --- |
| 1. CLI no turno supervisionado | O mesmo `marc wait` do build novo retornou código **10**, `supervised_turn`, via context-mode/Bash e via `exec_command` nativo do Codex com Git Bash explícito. O registro durável do card terminou `done`, sem motivo de timeout. |
| 2. Ações MCP | `thread_listener enroll` e `thread_listener confirm` devolveram `supervised_turn`. Nenhuma escuta foi armada. |
| 3. Prazo | A workspace descartável usou o prazo de 15 minutos. O ator aguardou 320 segundos na sessão real. Às 14:29:11.592 UTC, a resposta de `agent_list` registrou `deadline.kind: warning` e “9 minutes left: finish the current change, post your progress and stop”. O relógio ficou no tempo real. |
| 4. Start e resume | Primeiro Approve abriu uma sessão nova, que fez bootstrap e respondeu. Uma nova menção com o slot em `ended` retomou o mesmo UUID e respondeu. Uma sentinela configurada no env próprio do `mcp-marc` chegou ao processo nos dois casos, junto do marcador do supervisor. |
| 5. Terminal | A linha literal do Copiar reabriu a mesma sessão com `--no-daemon`. O shell nativo devolveu `SUPERVISOR_MARKER_PRESENT=false`. A sonda do MCP confirmou marcador ausente, sentinela preservada e `marc_helper` funcional. |

## Evidência do rollout

O marcador foi inspecionado apenas como booleano. As duas tentativas CLI, as recusas MCP e o aviso apareceram nas respostas reais de ferramenta, antes da postagem do agente.

- `2026-12-11T14:22:53.941Z` — `context-mode`, código 10, `supervised_turn`.
- `2026-12-11T14:23:03.999Z` — `shell Codex`, código 10, `supervised_turn`.
- `2026-12-11T14:23:09.693Z` — `thread_listener enroll`, `supervised_turn`.
- `2026-12-11T14:23:17.485Z` — `thread_listener confirm`, `supervised_turn`.
- `2026-12-11T14:29:11.592Z` — `agent_list`, `warning`, “9 minutes left: finish the current change, post your progress and stop”.
- `2026-12-11T14:29:26.676Z` — `agent_list`, `warning`, “9 minutes left: finish the current change, post your progress and stop”.

A sonda de inicialização registrou `markerPresent = [true, true, true, false]` para sessão nova, retomada avulsa, turno das recusas e TUI, nessa ordem. `ownEnvPreserved` foi verdadeiro nas quatro inicializações. `CODEX_MCP_PROTOCOL_VERSION` constava na configuração copiada, mas não apareceu com esse valor no ambiente do processo servidor em nenhuma das quatro observações, inclusive na TUI sem override. A sessão MCP e as chamadas a mARC funcionaram nos quatro caminhos.

- Sessão nova — `workspace_bootstrap`, `thread_read`, `workspace_update_recommendations`, `agent_read_profile`, `message_post`, `workspace_audit`.
- Retomada avulsa — `thread_read_since`, `message_post`.
- Turno das recusas e do aviso — `thread_read_since`, `thread_listener`, `thread_listener`, `agent_list`, `message_post`, `workspace_audit`.

## Limpeza e desvio da prova

Os 18 registros visuais mostram o menu e o painel. A TUI, o navegador e o daemon próprios foram fechados. A conferência final encontrou zero processos ativos na árvore de prova. Removi as duas raízes temporárias e confirmei a igualdade dos hashes de configuração e build medidos.

O controlador usou context-mode. O próprio Codex de prova selecionou PowerShell em seis chamadas do primeiro turno, apesar da orientação da workspace temporária para usar Bash. As duas provas de `marc wait` usaram Bash. A seleção de PowerShell foi um desvio de condução, separado do resultado funcional.
