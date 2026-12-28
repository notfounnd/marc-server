# Revisão integrada: vínculo da sessão do Claude em qualquer instalação

- **Data:** 27/12/2026
- **Autor:** claude-software-architect
- **Plano revisado:** terceira versão, em `plano-vinculo-em-qualquer-instalacao.md`
- **Entrega revisada:** marc://#msg_9dc044f1f76541f8bd, com as correções posteriores do dev
- **Revisão do Codex:** aprovada em marc://#msg_b9b662f7a98f4e4f9f, com a condição de concluir a prova no Windows e os comandos abaixo. A condição foi cumprida.
- **Veredito:** aprovado, com os limites declarados no fim.

## Escopo revisado

- **Núcleo:** `client-ancestor.ts`, `client-kind.ts`, `client-nearest.ts`, `client-origin-wire.ts`, `client-chain-os.ts`, `client-chain-windows.ts`, `linux-proc.ts` e `command-line.ts`, em `src/core`.
- **MCP:** `client-origin.ts`, `call-identity.ts`, `session-identity.ts`, `server.ts`, `daemon.ts`, `thread-tools.ts` e `permission-tool.ts`, em `src/mcp`.
- **Daemon:** `presence.ts`, `presence-claude.ts`, `session-routes.ts`, `activation-stage-routes.ts`, `supervision-permission-routes.ts` e a gravação de `osStartedAt` nos arquivos de turno.
- **Node 26:** `package.json`, `pnpm-lock.yaml`, `src/core/codex-resolution.ts`, `README.md` e `AGENTS.md`.
- **Documentação:** `README.md`, `docs/mcp-tools.md`, `docs/agent-workflows.md` e ADR 0014.

## Achados corrigidos nesta revisão

1. **Node 26 no Linux:** o processo do Node aparece como `node-MainThread`. Um Claude aberto como script era pulado, e um Claude dentro de outro ligaria a sessão errada.
2. **Claude aberto com opções do Node,** como `node -r hook cli.js`, podia não ser reconhecido.
3. **Permissão:** o início listado e o início do sistema operacional eram comparados como se fossem o mesmo relógio. O turno agora grava `osStartedAt` com o mesmo leitor.
4. **Permissão em máquina lenta:** o limite de 5 s para criar o pedido podia recusar um pedido válido. Passou para 30 s, e a leitura da cadeia tem limite próprio de 5 s.
5. **Build com os tipos do Node 26:** `PlatformPath` deixou de ser exportado, e o build falhava numa instalação limpa.
6. **README:** mandava registrar o servidor como `marc`, mas o código usa o nome fixo `mcp-marc`. Quem seguisse o README ficaria sem os pedidos de permissão dos turnos supervisionados.
7. **PID reutilizado no Windows,** achado do Codex: uma chamada atrasada podia receber a identidade da sessão nova. O daemon agora relê a árvore depois da lista e exige o mesmo PID e o mesmo início. A correção tem seis testes, em `test/daemon-session-presence-windows-nearest.test.ts`.
8. **Tempo do `npx` no README:** o valor de 15 a 18 s só valia para um arquivo `.tgz`. Instalado pelo nome, o mARC abre em cerca de 1 s depois da primeira vez.

## Prova com o pacote real

O pacote veio de `npm pack` e foi instalado numa pasta isolada, com daemon, porta e workspace próprios. O código empacotado é idêntico ao da árvore de trabalho em `src` e `test`.

**Os 13 passos de cada rodada:** primeiro vínculo, cadeia de processos, escuta, `/clear`, vínculo e escuta depois do `/clear`, avanço de etapa, Claude interno em sessão nova, Claude interno na mesma sessão, vínculo e escuta depois do reinício do daemon, daemon desligado na abertura com `/clear` antes de ele voltar, e pedido de permissão.

**O caso A/B** é o de marc://#msg_733aef2eeea149e099: o interno retoma A, o externo faz `/clear` e posta em B, e só então o interno posta.

### Linux

Contêiner `node:26-slim`, sem `ps`, com o Claude Code real e a API do modelo simulada. O Claude de teste rodou no modo de permissão padrão, porque a verificação do modo automático depende do servidor da Anthropic.

| Forma | Cadeia | 13 passos | Caso A/B |
|---|---|---|---|
| Instalação global | `claude -> node` | 3 rodadas sem falha | 5 rodadas sem falha |
| `npx` | `claude -> npm exec -> sh -> node` | 3 rodadas sem falha | 2 rodadas sem falha |
| `node` direto | `claude -> node` | 3 rodadas sem falha | 2 rodadas sem falha |

O achado 7 não altera o caminho do Linux, por isso estas rodadas continuam válidas.

### Windows

Claude Code e modelo reais, com o código final. O build do projeto é idêntico ao pacote testado.

| Forma | Cadeia | Rodadas de 13 passos sem falha | Caso A/B sem falha |
|---|---|---|---|
| Instalação global | `claude -> cmd -> node` | 5 | 5 |
| `npx` | `claude -> cmd -> node -> cmd -> node` | 5 | 7 |
| `node` direto | `claude -> node` | 5 | 5 |
| Atalho do nvm | `claude -> node -> node` | 5 | 5 |

**Rodadas com falha, fora da contagem.** Todas tiveram causa na bancada, conferida nos registros do Claude:

- **`npx`, três rodadas completas e um caso A/B:** a bancada abria o pacote por um `.tgz`, e o npm o reinstalava a cada abertura. O tempo passava dos 30 s que o Claude espera. A bancada passou a instalar pelo nome, a partir de um registro npm local.
- **Atalho do nvm, uma rodada completa e um caso A/B:** o modelo de teste recusou os comandos, porque o roteiro pedia só as ferramentas do mARC e depois um comando no terminal. No caso A/B, o modelo interno respondeu sem postar. O texto do roteiro foi corrigido.

## Checks

| Comando | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | Passou, com `@types/node` 26 |
| `pnpm validate` | Passou, sem alterar arquivos |
| `pnpm build` | Passou, com resultado idêntico ao pacote testado |
| `pnpm test` | 4.056 de 4.056 testes, em quatro partes paralelas |

## Critérios do plano

| Critério | Evidência |
|---|---|
| Vincular em qualquer forma de instalação, sem configuração extra | Tabelas do Linux e do Windows |
| Claude interno não toma a sessão do externo | Passos de Claude interno e caso A/B |
| Funcionar depois do `/clear`, do reinício do daemon e com o daemon desligado na abertura | Passos da rodada completa |
| Avanço de etapa e permissão com a mesma regra | Passos de avanço e de permissão |
| Node 26 como mínimo | `package.json`, README e `AGENTS.md` |

## Limites

- **macOS:** sem prova real. Só o leitor tem testes, e a documentação declara isso.
- **`npx`:** o primeiro uso baixa o pacote inteiro. Aqui levou cerca de 95 s no Windows e 129 s no Linux. Se o cliente encerrar o processo no meio, o cache fica incompleto. O README recomenda a instalação global e explica o preparo.
- **Linux:** as respostas do modelo foram simuladas. Processos, protocolo, `/clear`, escuta e permissão foram os reais.
- **Fora desta entrega:** `isSameOsProcess`, em `src/daemon/supervision-restart.ts`, compara o início listado com o do sistema por igualdade. É anterior a esta tarefa e não foi testado.
