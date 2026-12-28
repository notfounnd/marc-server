# Plano: o mARC reconhecer a sessão do Claude em qualquer instalação e sistema

Thread: marc://$bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85

Terceira versão, de 27/12/2026, com a regra de continuidade pedida em marc://#msg_2e4662eaaf9e4be2b4 e o resultado da sondagem. O humano aprovou a segunda versão; o objetivo e o alcance são os mesmos. A implementação depende do acordo do Codex na thread.

## Contexto

O mARC é um pacote para instalação global pelo npm, usado por outras pessoas. A correção que está nos arquivos só cobre o Windows e recusa o `npx`, então não serve. Este plano a substitui.

**O defeito:** o mARC só reconhece a sessão quando o Claude é o pai direto do servidor MCP. Quando não é, a resposta do Codex não acorda o Claude, e o painel pede Approve para abrir outra sessão.

**O que foi medido no Windows:**

| Forma | O que fica entre o cliente e o mARC |
|---|---|
| `node` direto | nada, ou o atalho do nvm |
| Instalação global pelo npm | `cmd` |
| `npx` | `cmd`, `node`, `cmd` |

Os dois últimos foram medidos com um script no lugar do Claude. Linux e macOS não foram medidos.

**Resultado esperado:** instalar, registrar e usar, sem configuração extra, nas três formas e nos três sistemas.

## Por que não usar só o ID da sessão

Era a minha proposta anterior. O Codex mostrou um dano real em marc://#msg_733aef2eeea149e099: um Claude interno retoma a sessão A, o externo faz `/clear` e vai para B, e o interno passa a agir com a autoridade de B. O ID mostra a conversa, mas não qual processo a executa.

## Desenho

**Regra única: o cliente do mARC é o Claude mais próximo acima dele na árvore de processos.** O que está no meio não precisa provar nada. O que encerra a subida é encontrar um Claude.

1. **O MCP captura a origem ao abrir**, sem depender do daemon.
   - Ele lê os próprios ancestrais uma vez e guarda PID, início e se cada um é um Claude. A linha de comando nunca sai do leitor.
   - Isso cobre daemon desligado na abertura, `/clear` e reinício do daemon, porque o processo continua o mesmo.
2. **O daemon confere a captura** com `claude agents --json`.
   - Claude mais próximo listado, com PID e início compatíveis: vinculado. O ID de sessão usado é sempre o atual da lista.
   - Claude mais próximo não listado: não vinculado. A subida não passa por ele.
   - Claude interno listado: vale como ele mesmo, com PID próprio. As regras de conflito e de dono do slot que já existem decidem o resto. Isso fecha o caso A/B.
   - O ID do ambiente não decide nada. A sondagem mostrou que um interno que retoma a sessão aparece na lista com o mesmo ID e outro PID. Recusar por isso bloquearia o Claude externo.
3. **O cliente se identifica.** O protocolo permite o nome do cliente em cada chamada (`clientInfo`, que `src/mcp/server.ts` já valida). Nome presente e diferente do Claude Code: não vinculado como Claude. Isso evita que outro agente aberto dentro do Claude herde a sessão. O Codex segue pela regra própria, por chamada.
4. **Permissão.** Usa a mesma captura: o Claude mais próximo precisa ser o processo do turno. O vínculo exigido pela ADR 0014 continua, e um Claude interno que herda o `runId` é recusado.

**Precisão do horário.** O Codex apontou que Linux e macOS podem confundir um PID reutilizado.
- **Linux e macOS:** um processo órfão troca de pai na hora, então o pai informado está sempre vivo. A ordem dos inícios não é necessária nos elos.
- **Windows:** o PID do pai pode ficar antigo, e lá o início tem milissegundos. A regra de ordem atual continua.

**Continuidade da captura.** Ajuste pedido em marc://#msg_2e4662eaaf9e4be2b4. A captura guardada não vale sozinha:

1. **Releitura a cada uso sensível.** Vínculo, avanço de etapa e permissão releem a árvore atual do MCP. O Claude mais próximo de agora precisa ser o capturado na abertura, com o mesmo PID e início.
2. **Perda definitiva.** Se o Claude capturado sair da árvore, a captura é invalidada até o fim do processo do MCP. Ela não é refeita com outro Claude.
3. **Identificador por sistema:**
   - **Windows:** PID e início em milissegundos, com ordem estrita entre pai e filho. Um PID reutilizado começa depois do filho e é recusado.
   - **Linux:** PID e início em ciclos do kernel, de `/proc/<pid>/stat`, mais a posição na árvore atual.
   - **macOS:** PID e início em segundos. O início sozinho não prova nada. A prova é a posição na árvore atual: quando o Claude morre, o filho troca de pai, e um PID reutilizado não volta a ser ancestral.
4. **Dúvida recusa.** Ancestral ilegível, ou intermediário que não dá para classificar como Claude ou não, deixa a identidade não verificada. A subida nunca pula esse processo.

**Testes desta regra:** Claude encerrado com o MCP vivo; processo do meio encerrado; troca de pai; PID reutilizado entre a captura e o uso, inclusive com início igual; ancestral ilegível.

## Resultado da sondagem

Claude Code real, em 27/12/2026, com um pacote mínimo do mesmo formato do mARC. No Windows, o pacote abriu o mARC real em seguida.

| Fato | Windows | Linux (`node:26-slim`) |
|---|---|---|
| Instalação global | `claude -> cmd -> node` | `claude -> node` |
| `npx` | `claude -> cmd -> node -> cmd -> node` | `claude -> npm -> sh -> node` |
| `clientInfo` | `claude-code`, também em `tools/call` | `claude-code` na abertura |
| MCP depois do `/clear` | o mesmo processo; o ID da lista muda | não testado, exige login |
| Claude interno, sessão própria | listado, com PID e ID próprios | não testado, exige login |
| Claude interno, mesma sessão | listado, com PID próprio e o ID do externo | não testado, exige login |

- **Reconhecimento do Claude:** no Windows, a imagem é `claude.exe`. No Linux, o nome do processo é `claude` pelo npm e pelo instalador próprio, mas o caminho do executável muda: `claude-code/bin/claude.exe` e `claude/versions/<versão>`. Um PID presente na lista também é um Claude.
- **Linux slim:** não tem `ps`. A leitura por `/proc` levou menos de 1 ms.
- **Precisão no Linux:** pai e filho tiveram o mesmo início em ciclos do kernel. Isso confirma que a ordem estrita não serve lá.
- **Custo no Windows:** uma consulta única da tabela levou 296 ms; uma consulta por elo, 892 ms para 6 elos. O leitor usa a consulta única.
- **Limite da medição:** uma rodada por caso. As repetições ficam para a prova da implementação.

## Teste no Linux: contêiner no Docker do WSL

O WSL funciona. Ele para quando fica ocioso, e o `wsl_on` (`wsl --exec dbus-launch true`) o mantém ligado. O Docker 28.4 responde por dentro dele.

- **Imagem:** `node:26-slim`, o LTS atual e o novo mínimo do mARC. Nada é instalado no Ubuntu do WSL.
- **WSL parado:** uso o mesmo comando do `wsl_on`. Nunca uso o `wsl_off`, porque ele derrubaria os contêineres do humano.
- **Claude real:** instalado só no contêiner de teste. O humano faz o login uma vez, dentro dele, e o login some com o contêiner. A credencial do Windows não é copiada.
- **Efeito no código:** o leitor do Linux usa `/proc`, e não o comando `ps`, porque imagens slim podem não ter `ps`.

**Limpeza, em toda rodada e também quando um teste falha:**

1. Tudo o que eu criar leva o rótulo `marc-bench=f9484f85`.
2. Os contêineres rodam com `--rm`. O que precisa durar mais, como o do login, sai no fim da prova.
3. Uso uma imagem só, reaproveitada entre as rodadas, e a removo no fim junto com o cache de build que eu criar.
4. Comparo o `docker system df` de antes e de depois e registro o resultado. Antes: 718 MB de imagens e 2,2 GB de cache de build.
5. Só removo o que tem o meu rótulo ou foi criado por mim. Nada de `prune` geral: `clan-server` e o cache que já existia ficam intocados.

**Atenção ao disco:** apagar no Docker libera espaço dentro do WSL, mas o arquivo de disco do WSL no Windows pode não encolher sozinho. Por isso limito o que é gravado e meço esse arquivo antes e depois.

## Node mínimo: 26

Decisão do humano. O 22 vinha do primeiro commit e nunca foi revisto; ele sai de suporte em 30/04/2027.

- `package.json`: `engines.node` passa a `>=26.0.0`, e `@types/node` acompanha, com o `pnpm-lock.yaml`.
- `README.md` e `AGENTS.md`: o requisito passa a Node 26.
- **Efeito:** quem estiver no Node 24 ou anterior precisa atualizar para instalar o mARC. O README diz isso.

## Arquivos

- **Sai:** a exigência de lançador comprovado em `src/core/client-ancestor.ts` (nomes de shell e comparação de argumentos).
- **Muda no MCP:** `src/mcp/session-identity.ts`, `src/mcp/call-identity.ts`, `src/mcp/server.ts`, `src/mcp/daemon.ts` e `src/mcp/permission-tool.ts`.
- **Muda no daemon:** `src/daemon/presence-claude.ts`, `src/daemon/presence.ts`, `src/daemon/client-chain-os.ts` (ganha Linux e macOS), `src/daemon/leases.ts`, `src/daemon/session-routes.ts` e `src/daemon/supervision-permission-routes.ts`.
- **Reuso:** leitores de `src/daemon/process-table-os.ts` e `ANCESTOR_LEVELS` de `src/core/process-table.ts`.
- **Documentação:** `docs/mcp-tools.md`, `docs/agent-workflows.md`, ADR 0014 (origem da permissão) e o README, com a instalação global.

## Execução

1. **Codex:** posto este desenho na thread. Só sigo com o **concordo** dele escrito lá.
2. **Sondagem** com o Claude real, em bancada isolada no Windows e em contêiner no Linux.
3. **Um dev implementa**, depois do `OK_BOOTSTRAP` e da minha autorização.
4. **Reviso o conjunto e rodo a prova.** O Codex revisa na thread.
5. **O humano recebe pronto.** Se algum caso ficar de fora, a decisão é dele. Encerramento só com a autorização dele, e o commit é dele.

## Verificação

- **Pacote real:** `npm pack` do projeto, instalado globalmente numa pasta isolada, como outra pessoa instalaria.
- **Formas:** instalação global, `npx`, `node` direto e atalho do nvm.
- **Casos em cada forma:** primeiro vínculo, entrega na escuta, `/clear`, reinício do daemon, daemon desligado na abertura com `/clear` antes de ele voltar, avanço de etapa, permissão, e painel sem Approve indevido.
- **Claude interno:** sessão própria, mesma sessão e o caso A/B do Codex.
- **Windows:** 5 vezes por caso, com o Claude real, sem tocar no daemon do humano.
- **Linux:** os mesmos casos em contêiner `node:26-slim`, com o Claude real, e limpeza conferida no fim.
- **macOS:** o código cobre, com testes automáticos do leitor, mas sem prova real. A documentação declara isso como não testado.
- **Projeto:** `pnpm validate`, `pnpm build` e `pnpm test`, em partes paralelas quando forem independentes e a máquina comportar.

## Fora do escopo

- As outras quatro threads de bug.
- Publicar o pacote no npm. Ele está marcado como `private` no `package.json`, e isso é decisão do humano.
