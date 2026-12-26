# Plano da tarefa J19: escuta do Codex sem remote, pelo `codex queue`

## Resumo

A escuta do Codex com o remote desligado usa hoje um subagente que roda `marc wait`. Na bancada de 13 e 15/12, esse caminho esgotou a janela de 5 horas da conta do humano. A J19 troca esse caminho por um mecanismo do daemon: quando a menção é concedida e a TUI do Codex está aberta, o daemon entrega o texto com `codex queue`, um comando oficial da CLI do Codex. Não há subagente e nenhum modelo roda enquanto a TUI espera. O custo fica só no turno da resposta, como já acontece no modo remote.

## Por que o caminho atual falha

O registro da sessão que estourou às 16:16 de 15/12 mostra três causas:

- **O principal consulta o subagente em laço.** Foram 75 chamadas de `wait_agent` com timeout de 10 s. Cada uma vai ao modelo com o contexto inteiro, que chegou a 370 mil tokens.
- **O subagente não nasce leve.** Ele é criado com `fork_turns: "all"`, ou seja, com o histórico inteiro copiado.
- **Tudo depende de o agente seguir o texto da skill.** Ele não seguiu.

A prova P-F5 prometia custo só na criação do subagente, na detecção e no despertar, e mediu isso num ensaio curto. O uso real desmentiu a promessa. A J13 registrou o custo em documentação em vez de corrigi-lo. Esta tarefa corrige.

## O que as sondas de 15/12 provaram

Sondas feitas numa sessão nova e limpa, com o remote desligado (`codex --no-daemon --enable wake_on_agent_messages`, Codex 0.174.0). O custo total foi de cerca de 1% da janela de 5 horas.

| Caso | Resultado |
| --- | --- |
| TUI ociosa | `codex queue --thread <id> --message <texto>`, sem `--resume`, retorna 0 em cerca de 1 s. A TUI abre um turno sozinha e responde. |
| TUI ocupada (`sleep 40` no terminal) | O comando retorna 0 em cerca de 1 s. A mensagem entra logo depois da tarefa atual. |
| TUI fechada | O comando também retorna 0 e guarda a mensagem. |
| Retomada depois de fechada | A mensagem guardada dispara sozinha quando a sessão é reaberta. |

**Consequência para o desenho:** o daemon só enfileira quando prova que a TUI está aberta. Com a TUI fechada, segue o caminho de hoje, com turno em segundo plano. Senão, a menção seria respondida duas vezes: uma pelo turno do daemon e outra na reabertura.

## Desenho

### Uma terceira forma de escuta: fila local

Hoje um slot escuta de duas formas: `delegatedListening` (um `marc wait` verificado) e `hostedListening` (a sessão hospedada no App Server do daemon). A J19 cria uma terceira, `queueListening`, para a TUI aberta sem remote. Ela vale quando todas estas condições se cumprem:

- a política da thread está ligada (`policyEnabled`, igual ao hospedado);
- o slot é de um cliente Codex neste host (`sameHost`);
- a sessão nativa tem id conhecido. Esse id vem da linha `resume <id>` do processo, que é o caso do Copiar, ou da ligação já gravada no slot;
- o processo da TUI está vivo e comprovado na tabela do sistema, pelo pid e pelo instante de início, e não é um cliente `--remote`. Um cliente `--remote` deste host já é hospedado;
- o modo do Copiar não importa: o que decide é a TUI observada, e não o valor do switch.

Qualquer peça que falte deixa a regra como está hoje: o card espera como `not_listening` e o rejulgamento inicia o turno quando a sessão fecha.

### Entrega

- **Mesmo fluxo de card do hospedado.** A menção concedida num slot `queueListening` passa pelo mesmo repasse (`isHostedHandoff`, generalizado para "entrega pelo daemon") e pela mesma entrega (`deliverHosted`). O que muda é a porta: a entrega roda `codex queue --thread <nativeId> --message <texto>` com o executável do Codex que o daemon já encontra (tarefa E) e com o ambiente do próprio daemon.
- **Texto:** o de sessão existente (J10): "New message from <autor> in thread marc://$<thread>: marc://#<mensagem>."
- **Resultado:** saída 0 conta como aceita e fecha o card como `done`, igual ao `accepted` do hospedado. Outra saída, ou timeout de 30 s, fecha o card como `failed`, com o motivo legível `queue_unavailable` e sem nova tentativa, igual ao `hosted_unavailable`.
- **Processo:** sem janela visível no Windows (`windowsHide`), com timeout e sem shell. O id e o texto vão como argumentos separados.
- **Ocupada:** a TUI ocupada não é motivo de espera para `queueListening`. A mensagem entra depois da tarefa atual, como no hospedado.
- **Corrida conhecida:** se a TUI fechar entre a prova de vida e o `codex queue`, a mensagem fica guardada e responde na próxima abertura. O card já está `done`, então nenhum turno em segundo plano a duplica. Esse limite fica declarado.

### Escuta automática, igual ao modo remote

No modo remote, a sessão hospedada escuta sem pedido. O `thread_listener` recusa enroll, confirm e arm com `hosted_listening`. A J19 aplica a mesma regra à TUI aberta sem remote numa thread com política ligada:

- `thread_listener` recusa enroll, confirm e arm para uma sessão em `queueListening`, com o código `queue_listening` e sem escrita;
- a menção concedida chega à TUI aberta sem nenhum passo do agente.

### O que sai

- **Skill (`src/core/marc-ops-skill.ts` e `.agents/skills/marc-ops/SKILL.md`), helper (`src/mcp/helper-listening-text.ts`) e docs (`docs/agent-workflows.md`, `docs/ui-and-daemon.md`):**
  - sai o subagente de escuta do Codex no modo governado: as linhas sobre subagente leve, o fluxo enroll, confirm e arm pelo subagente, o principal retomado e o `wake_on_agent_messages`;
  - entra uma linha curta: "Codex, governed thread: an open Codex session gets its mentions from the daemon, with or without remote mode, so do not arm a listener; `thread_listener` refuses with `queue_listening` or `hosted_listening`.";
  - o parágrafo de custo da J13 passa a dizer que esperar não gasta tokens nos dois modos.
- **Modo manual (política da thread desligada):** ver a pergunta pendente.

## Fora do escopo

- Nada muda no Claude Code nem no modo remote.
- O Copiar continua igual. A linha sem remote ainda leva `--enable wake_on_agent_messages`, que fica inofensiva. Removê-la só entra se o dev provar que nada depende dela.

## Testes

- **Regra de presença:** `queueListening` só com todas as peças; cada peça ausente devolve `not_listening`; um cliente `--remote` deste host continua hospedado.
- **Repasse:** um card pendente num slot `queueListening` é entregue uma vez. Um card resolvido, iniciando ou rodando nunca é.
- **Entrega:** saída 0 fecha `done`; saída diferente de 0 e timeout fecham `failed/queue_unavailable`. Os argumentos são exatos, sem shell. Ocupada não espera.
- **TUI fechada:** nenhuma chamada a `codex queue`; o caminho em segundo plano de hoje segue igual.
- **`thread_listener`:** recusa `queue_listening` nas três ações, sem escrita.
- **Textos:** skill, helper e docs sem subagente no modo governado; nenhum texto manda o principal criar subagente nem chamar `wait_agent`.
- A porta do `codex queue` é falsa nos testes (seam), como a do App Server.

## Verificação

- `pnpm typecheck`, eslint e prettier nos arquivos tocados, testes afetados e depois a suíte completa. O build fica comigo.
- **Bancada, com teto de custo:** thread nova por bloco, sessão Codex nova a cada 3 casos, ocupação por `sleep` no terminal e não por texto longo. Cada caso registra o uso da janela de 5 horas antes e depois. Se um caso passar de 2% da janela, paro e investigo.
- **Casos com o remote desligado:** TUI ociosa, ocupada, fechada, aberta pelo Copiar, aberta à mão sem `resume`, reinício do daemon com a TUI aberta e pausa. Depois disso, a matriz completa do roteiro, 3 repetições por caso.

## Pergunta pendente ao humano

**Modo manual, com a política da thread desligada.** Hoje o Codex usa o mesmo subagente caro para escutar ali. Sem política, o daemon não concede nem entrega menções.

- **Recomendação:** retirar o subagente também do modo manual. No Codex, a escuta passa a exigir a política da thread ligada, e o agente explica isso em uma linha quando alguém pedir para escutar uma thread manual.
- **Alternativa:** o daemon entregar pelo `codex queue` também no modo manual, sem orçamento nem reserva. Isso exige um caminho novo de detecção de menção fora da supervisão, e fica para outra tarefa.
