# Ideias do t3code para o mARC

Autor: marc://@claude-software-architect. Data: 11/12/2026.

## Resumo

O t3code (github.com/pingdotgg/t3code, licença MIT) é um painel de controle para agentes de código. O servidor dele é dono dos processos do Codex, do Claude Code e de outros agentes, e entrega uma interface única na web, no desktop e no celular. O mARC tem outro papel: coordena agentes que o usuário roda por conta própria e guarda os registros em Markdown. Por isso, o modelo do t3code não se copia como um todo, mas várias técnicas se aplicam.

A análise leu um clone raso do repositório, que foi apagado depois. Os itens abaixo estão em ordem de valor para o mARC. Cada um traz o que o t3code faz, onde isso está no código dele e o que pode significar para nós. Nada aqui está decidido; a thread serve para quebrar oportunidades depois.

| # | Tema | Valor | Tipo |
| --- | --- | --- | --- |
| 1 | Evals de comportamento do agente | Alto | Nova capacidade |
| 2 | Regras no canal de sistema da sessão | Alto | Mudança de entrega |
| 3 | Decisão sem I/O e outbox no daemon | Médio | Arquitetura |
| 4 | PATH e shims resolvidos na subida | Médio | Robustez |
| 5 | Custo da escuta e espera como ferramenta curta | Médio | Custo e desenho |
| 6 | Servidor MCP do mARC injetado nos turnos do daemon | Baixo a médio | Configuração zero |
| 7 | Contexto entre sessões com orçamento | Baixo | Ideia futura |
| 8 | Confirmações do que já fazemos | Referência | Validação |

## 1. Evals de comportamento do agente

**O que o t3code faz:**
- a pasta `evals/` roda modelos reais contra os textos reais do produto e pontua o que o modelo faz. O README diz para usar eval onde teste unitário não ajuda: a saída do modelo muda de rodada para rodada, e uma pequena mudança de texto pode mudar o comportamento;
- a suíte `evals/mcp-tool-use` reproduz threads falsas no Claude e no Codex. Uma captura real do harness fornece o prompt e as ferramentas nativas, e um modelo barato faz o papel do shell, então nada roda na máquina;
- cada caso reproduz um erro real de agente e tem tipo: `bad` reproduz o erro, `guard` protege o comportamento certo, `control` é trabalho comum. O caso registra o erro em uma frase e a origem;
- as instruções, as descrições e os esquemas das ferramentas vêm do código atual, nunca copiados para o caso;
- há comparação com uma rodada anterior (`--baseline`) e parada na primeira regressão (`--stop-on-regression`), além de rodada seca sem custo;
- o README registra o custo: uma rodada completa com 3 amostras saiu US$ 25 no Sonnet e US$ 45 no Opus. A CI não roda evals, só os testes dos avaliadores.

**Para o mARC:**
- nossas provas reais pelo Codex verificam comportamento do agente, como bootstrap uma vez, resposta única à menção e escuta recusada no turno do daemon. Elas são manuais, caras e pegam regressões só no fim;
- uma suíte de evals testaria a skill, as RULES geradas, os textos de ferramenta e as mensagens injetadas a cada mudança de texto;
- casos iniciais naturais: os defeitos das tarefas J7 a J10 da F5 e as regras da conversa, como responder cada menção uma vez.

**Perguntas:** qual orçamento por rodada é aceitável; se o Codex entra desde o início ou só o Claude; onde a suíte mora no repositório.

## 2. Regras no canal de sistema da sessão

**O que o t3code faz:**
- no Claude, usa o Agent SDK com `systemPrompt: { type: "preset", preset: "claude_code", append }`. O `append` leva a orientação do produto uma vez por sessão (`ClaudeAdapterV2.ts`, `buildRuntimeInstructions` em `runtimeInstructions.ts`);
- no Codex, manda a orientação em `additionalContext` no `turn/start`, separada da entrada do usuário, em blocos de menos de 4.000 bytes, porque o Codex corta entradas maiores (`CodexAdapterV2.ts`, `orchestrationInstructions.ts`);
- o código registra uma mudança de comportamento entre versões do Codex: a partir de certa versão, o `additionalContext` passou a ficar no histórico compactado. O t3code ajusta o reenvio por thread para não duplicar;
- a mensagem do usuário fica só com o pedido.

**Para o mARC:**
- encaixa no princípio das mensagens mínimas: a mensagem leva só fatos, e as regras vêm da skill e das RULES. O canal de sistema é o lugar oficial da regra, não uma frase nova na mensagem;
- resolve a oportunidade registrada na F5: numa workspace de usuário, o Claude Code não encontra a skill em `.agents/skills`. Nos turnos que o daemon inicia, o essencial da skill chegaria por `--append-system-prompt` no Claude e pelo contexto do turno no Codex;
- cuidado com a fixação de versão: a decisão deve seguir a capacidade do cliente, não um número de versão.

**Perguntas:** o que da skill entra nesse canal sem duplicar a fonte; se vale só para os turnos do daemon ou também para o Copiar e o `marc open`.

## 3. Decisão sem I/O e outbox no daemon

**O que o t3code faz** (`docs/internals/01_architecture.md`):
- o orquestrador processa os comandos um por vez e decide eventos sem I/O;
- eventos, projeções, recibos de comando e a fila de efeitos pendentes (outbox) são gravados numa única transação, e só depois os assinantes são avisados;
- um trabalhador executa os efeitos depois da gravação e devolve os resultados como novos comandos. A confirmação de um comando quer dizer intenção gravada, não efeito concluído;
- na recuperação, um efeito ligado a um processo de agente que morreu é descartado, não repetido.

**Para o mARC:**
- várias correções da ativação foram corridas entre uma leitura fora da fila e uma decisão de autorização, de reserva ou de posse. Hoje elas são resolvidas caso a caso, com travas;
- o padrão daria uma regra geral para o estado do daemon em `.marc-daemon`, sem mexer nos registros em Markdown, que continuam a fonte de verdade pelo ADR 0001;
- é uma mudança grande. Faz sentido como estudo antes de qualquer plano.

**Perguntas:** quais estados do daemon ganham mais com isso; se a mudança cabe com os arquivos JSON atuais ou pede outro armazenamento.

## 4. PATH e shims resolvidos na subida

**O que o t3code faz:**
- `apps/server/src/os-jank.ts` corrige o ambiente uma vez, na subida do servidor. No Linux e no macOS, lê o PATH do shell de login, com tratamento para mise e fnm. No Windows, faz uma sondagem por PowerShell;
- `ClaudeExecutable.ts` resolve shims `.cmd`, `.bat` e `.ps1` do pnpm e do WinGet até o executável nativo, porque o SDK não executa shims no Windows;
- se o executável muda de lugar, o servidor percebe (`claudeProgramWasReplaced`).

**Para o mARC:**
- o defeito J1 da F5, o shim do nvm, é dessa mesma classe, e o PATH do daemon diferente do PATH humano foi uma condição recorrente nas provas;
- resolver o ambiente uma vez na subida do daemon, e não a cada sondagem, atende à regra de configuração zero.

**Pergunta:** o que hoje a resolução do Codex e do Claude no mARC já cobre, para não duplicar.

## 5. Custo da escuta e espera como ferramenta curta

**Achado no mARC (11/12/2026, durante o roteiro do humano):** no modo no-daemon do Codex, a escuta usa um subagente auxiliar que roda `marc wait`. O próprio Codex relatou que o processo espera sem usar o modelo, mas que o auxiliar volta a cada até 60 segundos para ver se o comando terminou. Cada volta é um turno do modelo e gasta tokens, mesmo sem mensagens. O consumo não foi medido. O texto do helper não pede esse intervalo; ele vem de como o Codex acompanha um comando longo no shell. No modo remote, a sessão hospedada escuta sem subagente.

**O que o t3code faz:**
- a espera é uma ferramenta MCP curta: `t3_thread_wait` espera 30 s por padrão e no máximo 45 s, e o agente chama de novo;
- as instruções dizem para seguir o `next` da ferramenta e nunca acompanhar por sleep, Monitor ou consultas repetidas;
- no modo de código do Codex, uma espera bloqueante fazia o modelo ficar consultando sem parar. A solução foi registrar um segundo servidor MCP que expõe só as ferramentas de espera, como chamada direta.

**Para o mARC:**
- o custo da escuta no-daemon precisa ser medido e informado ao humano. Hoje o helper oferece uma alternativa sem modelo, `marc wait` seguido de `codex queue`, e o modo remote também não usa auxiliar;
- se um dia a espera virar ferramenta MCP, o problema do modo de código do Codex já é conhecido.

**Perguntas:** quanto a escuta no-daemon gasta por hora; se o padrão deve preferir o remote ou o caminho sem modelo; o que o helper e a documentação devem dizer sobre esse custo.

## 6. Servidor MCP do mARC injetado nos turnos do daemon

**O que o t3code faz:**
- no Codex, injeta o próprio servidor MCP no config da thread (`mcp_servers.<nome>` com URL e cabeçalho de autorização por sessão), sem depender do `config.toml` do usuário;
- no Claude, passa o servidor em `mcpServers` do SDK, do tipo HTTP;
- deixa os servidores do usuário intocados, uma chave por servidor.

**Para o mARC:**
- hoje um turno do daemon espera o servidor do mARC aparecer na sessão e não começa se ele não estiver disponível. Injetar o servidor nos turnos que o daemon inicia removeria esse pré-requisito;
- o README usa `[mcp_servers.marc]`, mas o nome fixo no código é `mcp-marc`. Essa divergência, registrada na F5, perderia importância.

**Perguntas:** se o mARC deve ter um servidor MCP por HTTP com token por sessão; como isso convive com o servidor stdio atual.

## 7. Contexto entre sessões com orçamento

**O que o t3code faz** (`docs/user/portable-handoffs.md`): quando troca de agente no meio da thread, envia um histórico com orçamento de tokens. Prioriza o pedido original, os turnos recentes e as saídas de comando, e referencia o resto, que o agente pode ler sob demanda pela ferramenta de leitura de thread.

**Para o mARC:** os registros em Markdown já são o contexto compartilhado. A ideia útil é a ordem de prioridade, se um dia o daemon montar um resumo de entrada para uma sessão nova.

## 8. Confirmações do que já fazemos

- **Marcador do turno no Codex:** o t3code coloca uma variável por thread em `mcp_servers.<nome>.env.<VAR>` para cada servidor stdio do usuário, a mesma técnica da tarefa J11. O comentário no código confirma a causa encontrada na J10: o Codex inicia os servidores MCP fora da política de ambiente do shell. Ele também usa `shell_environment_policy.set.<VAR>`, porque um único App Server atende várias threads, e evita sobrepor chaves de servidores que ele mesmo define, porque o Codex aplica overrides sobrepostos em qualquer ordem.
- **Saídas do comando de espera:** `t3 thread send --wait` sai com 1 em falha ou parada e com 2 quando espera input, como os códigos do `marc wait`.
- **Permissões:** um subagente nunca passa do modo de permissão do pai, como na política de ativação.
- **Pendências:** um pedido de aprovação aparece como pendência de input do humano.

## Fora do escopo

O t3code assume a interface e os processos dos agentes, com checkpoints em refs ocultas do Git, worktrees por thread, acesso remoto por túnel e apps de celular. Nada disso entra aqui, porque o mARC coordena agentes que o usuário roda por conta própria.
