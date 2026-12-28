# Revisão integrada: vínculo da sessão do Claude com um lançador no meio

- **Data:** 26/12/2026
- **Autor:** claude-software-architect
- **Plano revisado:** quarta versão, em `plano-vinculo-com-lancador-no-meio.md`
- **Veredito:** aprovado tecnicamente. O Codex aprovou em marc://#msg_ef4bb7b9e2f14dd884, condicionado aos três checks completos, que passaram. O aceite do humano está pendente.

## Escopo revisado

- **Código:** `src/core/client-ancestor.ts`, `src/daemon/client-chain-os.ts`, `src/daemon/presence-claude.ts`, `src/daemon/presence.ts` e `src/daemon/supervision-permission-routes.ts`.
- **Testes:** oito arquivos novos, as fixtures que passaram a injetar o leitor da cadeia e o ambiente do `startWait`.
- **Documentação:** `docs/mcp-tools.md` e `docs/agent-workflows.md`.

## Critérios e evidências

| Critério | Implementação | Evidência |
|---|---|---|
| Pai listado continua igual, sem leitura de processos | `presence-claude.ts` | Teste de regressão e passo 5 da bancada |
| Sessão vinculada com o atalho do nvm no meio | `proveChain` e `claudeAncestorOf` | Passo 2 da bancada |
| Ordem estrita dos inícios | `climb` | Testes de início igual e invertido; atalho real aceito na bancada |
| Processo do meio aceito só como repassador ou shell | `isLauncherOf` | Testes de lançadores e passo 6 da bancada |
| ID de sessão nunca torna a cadeia aceitável | A regra não recebe o ID | Testes com ID igual e diferente; passo 6b |
| Permissão indireta só com a cadeia provada | `supervision-permission-routes.ts` | Testes da rota; não exercitada na bancada |
| Argumentos nunca expostos | Resumo SHA-256 só em memória | Leitura do código e testes do leitor |
| Linux e macOS iguais a antes | Leitor indisponível fora do Windows | Teste com `platform_unsupported` |

## Achados corrigidos

**Revisão do principal.** A primeira entrega julgava a leitura inteira para detectar ciclos, inclusive os elos acima do Claude listado. Um PID reutilizado ou a cauda `0 -> 0` poderia recusar um vínculo correto. O dev removeu essa checagem. A ordem estrita já impede ciclos no trecho percorrido. Dois testes novos falharam no código anterior e passaram depois da correção.

**Revisão do Codex (P2).** O teste novo da rota herdava `MARC_SUPERVISOR_RUN_ID` quando o executor era um turno supervisionado, e o `marc wait` saía com código 10. O `startWait` agora limpa essa variável. O Codex repetiu os três arquivos que usam a fixture, com e sem o marcador, e todos passaram.

## Prova real

A bancada usou uma cópia do código atual, com daemon, porta e workspace próprios. O Claude Code e o Codex eram os instalados na máquina, em pseudoterminal oculto. A comparação final mostrou que o `src` da cópia era idêntico ao da árvore de trabalho.

| Passo | Resultado | Repetições |
|---|---|---|
| Cadeia de três processos com o atalho do nvm | Confirmada | 6 |
| Primeira mensagem vincula a sessão | `online`, entre 9,9 e 12,4 s, incluindo o turno do modelo | 6 |
| Menção acorda o `marc wait` | Código 0, entre 1,1 e 2,2 s | 6 |
| Depois de `/clear` | Vínculo com a sessão nova e menção entregue | 6 |
| Depois de reiniciar o daemon | Vínculo mantido e menção entregue | 6 |
| Node real como pai direto: vínculo | `online` | 6 |
| Node real como pai direto: menção | Código 0 | 5 |
| `claude -p` interno, em sessão nova | Postou e não tomou o slot | 5 |
| `claude -p` interno, retomando a mesma sessão | Postou e não tomou o slot | 5 |
| Cards de Approve para o Claude | Nenhum | 5 |
| Codex real: vínculo e entrega pela fila | Dono `codex.exe`, resposta entre 15 e 21 s | 5 |
| Líder com o atalho avança a etapa por `advanceTo` | De planning para execution e para review | 5 |

**Interrupção:** a série de cinco ciclos parou no segundo, porque o Claude Code encerrou os processos em segundo plano por falta de memória na máquina. Os 22 passos já registrados tinham passado. As repetições restantes rodaram uma por vez, fechando a bancada entre elas.

**Painel:** capturei a UI uma vez, com o atalho no meio e uma menção pendente. A sessão aparece `online` e não há Approve. Como ela não estava escutando, o aviso é "open but not listening".

## Checks

Executados por mim na árvore de trabalho, depois da última mudança e da aprovação do Codex:

| Comando | Resultado |
|---|---|
| `pnpm validate` | Passou, sem alterar nenhum arquivo |
| `pnpm build` | Passou |
| `pnpm test` | 3.991 de 3.991, sem falhas nem skips, em 4 min 55 s |

A única mudança depois da bancada principal foi a fixture de teste. O `src` testado na bancada é o mesmo da entrega.

## Limites

- MCP aberto por `npx` ou outro gerenciador de pacotes continua sem vínculo.
- Linux e macOS continuam sem prova da cadeia.
- O `claude -p` interno gera um registro de conflito no slot, sem mudar o dono. É o comportamento previsto para uma identidade não verificada.
- A permissão indireta foi provada só por testes automatizados.
- `test/cli-wait-fixtures.ts` e `test/cli-wait-governed.test.ts` também copiam `process.env`. São anteriores a esta tarefa e ficaram fora do escopo.
- Codex aberto por um lançador `cmd` segue como risco registrado, fora do escopo.
