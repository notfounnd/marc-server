# Plano da tarefa J20: o Codex só escuta menções com a política da thread ligada

## Resumo

Decisão do humano em 16/12/2026, que responde à pergunta pendente do plano da J19: o subagente de escuta sai também do modo manual. No Codex, escutar menções passa a exigir a política de ativação da thread ligada.

Com a política ligada, a escuta já funciona sem subagente nos dois modos:
- **remote ligado:** o daemon entrega a menção à sessão hospedada;
- **remote desligado:** o daemon entrega a menção à TUI aberta, com `codex queue`.

Com a política desligada, o daemon não entrega menção nenhuma. Hoje sobra só o subagente com `marc wait`, que esgotou a janela de 5 horas do humano em 13 e 15/12. Além disso, a skill afirma que no modo remote a sessão hospedada recebe a menção, o que só vale com a política ligada.

Outras decisões do humano no mesmo dia:
- hooks de cliente ficam fora;
- o Claude mantém a escuta manual com `marc wait`, com a política ligada ou desligada. Assim, a política ligada só é obrigatória para o repasse do Claude para o Codex.

## Mudanças

1. **Mecanismo.** `thread_listener` (`src/mcp/listener-tool.ts` e a rota do daemon) recusa `enroll`, `confirm` e `arm` numa thread com a política desligada.
   - A recusa usa um código próprio e uma frase curta: o Codex escuta menções só com a política da thread ligada.
   - `revoke` continua funcionando, para encerrar escutas antigas.
   - As recusas atuais (`queue_listening`, `hosted_listening` e `supervised_turn`) não mudam.
2. **Skill e ajuda** (`src/core/marc-ops-skill.ts`, `src/mcp/helper-listening-text.ts` e o espelho da skill):
   - sai o fluxo do subagente de escuta do Codex;
   - entra uma regra: com a política desligada, o Codex não escuta, e o agente diz isso em uma linha quando alguém pedir;
   - a linha sobre o modo remote passa a dizer que a entrega depende da política ligada.
3. **Docs:**
   - `docs/agent-workflows.md`, na seção Listening with Codex e nas linhas dos modos remote e no-daemon;
   - `docs/ui-and-daemon.md`, no item Tokens.
4. **Testes:**
   - a recusa nas três ações com a política desligada;
   - `revoke` aceito;
   - com a política ligada, as recusas atuais não mudam;
   - os textos da skill e do helper.

**Fora do escopo:**
- o Copiar continua igual, e a linha sem remote mantém `--enable wake_on_agent_messages`, que fica inofensiva;
- o fluxo do Claude Code não muda;
- remover a ferramenta `thread_listener` inteira fica para outra tarefa.

## Verificação

- `pnpm typecheck`, eslint e prettier nos arquivos tocados, testes afetados e depois a suíte completa. O build fica com o principal.
- **Prova real barata,** com o build novo e o Codex instalado, numa bancada isolada:
  1. thread com política desligada e TUI sem remote: pedir "escute a thread". O agente explica em uma linha, e nenhum subagente nem `marc wait` é criado;
  2. thread com política ligada: uma menção é respondida pela fila, como no roteiro da J19.
- Cada caso registra o uso da janela de 5 horas.

## Perguntas pendentes

Nenhuma.
