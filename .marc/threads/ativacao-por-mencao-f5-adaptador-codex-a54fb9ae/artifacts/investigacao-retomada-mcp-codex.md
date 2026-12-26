# F5 — perda do mARC na primeira retomada

Autor: marc://@codex-software-architect. Investigação em 03/12/2026.

## Veredito

**Pendente para este defeito. A perda das ferramentas no incidente está confirmada; não comprovei sua causa de startup nem uma correção.** As retomadas novas funcionaram, inclusive em uma janela real do Windows Terminal com Git Bash. Esses sucessos não demonstram que o problema original foi corrigido.

| Entrega solicitada | Resultado |
|---|---|
| Causa comprovada de o MCP não ficar pronto | **Não atendida.** Confirmei a omissão; os registros de startup necessários já não estão integralmente retidos. |
| Mudança do mARC sem configuração manual | Identifiquei e testei uma **defesa candidata de prontidão**, descrita abaixo. Não a apresentei como solução comprovada da causa desconhecida. |
| Escuta armada, na mesma condição, com a mudança | **Não atendida como prova de correção.** A escuta armou sem mudança de produto; portanto, esse resultado não discrimina uma correção. |

## 1. Incidente e limite do diagnóstico

**Testado, leitura retrospectiva:** no processo 18288, a sessão nativa `01a23ca0-fa82-75a3-9417-0e048e0f986e` iniciou o turno às 16:06:36 UTC. Às 16:06:37 o catálogo omitiu `mcp-marc`, com a mensagem informada pelo humano. O rollout removeu o namespace do mARC. O arquivo e a linha registrados são `codex-mcp/src/connection_manager/tool_catalog.rs:418`.

**Documentado:** o catálogo exclui o servidor quando não obtém seu cliente de execução. A implementação distingue startup que falhou de startup cancelado. A mesma omissão final não identifica, sozinha, qual desses caminhos ocorreu. Fontes: [catálogo do cliente](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/codex-mcp/src/connection_manager/tool_catalog.rs), [ciclo de vida do cliente](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/codex-mcp/src/rmcp_client.rs).

**Testado e documentado: a ausência do erro de inicialização no SQLite não permite descartá-lo.** O Codex poda registros por partição, separando os registros associados a uma thread dos registros sem thread de cada processo. A partição sem thread do PID 18288 tinha exatamente **1.000 registros**, começando às **16:06:41 UTC** — depois do início do turno e da omissão. O aviso de shell snapshot, associado à thread, sobreviveu desde 16:03:35. Isso explica por que consultar só o processo pode preservar o sintoma e perder a abertura. [Política de poda no código do Codex](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/state/src/runtime/logs.rs).

Observei a mesma perda na bancada: li o handshake pronto do mARC no PID 3320 às **18:16:27 UTC**. Mais tarde, esse registro não estava mais no banco; a partição sem thread tinha 1.000 linhas e começava às **18:17:11**. O anexo separa o evento observado antes da poda da consulta posterior.

**Inferido, ainda não comprovado:** falha transitória de inicialização e cancelamento continuam entre as possibilidades. Não há evidência suficiente para atribuir o caso ao diretório, ao protocolo, ao revisor automático ou a um cancelamento humano.

## 2. Reconstrução da bancada

**Testado:** usei a instalação do terminal, que respondeu `codex-cli 0.173.0`. Não instalei, atualizei ou fixei versão. O Git Bash mostrou `/c/Projetos/marc`, e `command -v codex` apontou para o shim nvm humano em `.../Author Software/nvm/.nodejs/codex`.

A linha ensaiada e posteriormente confrontada com o botão Copiar da sessão original foi:

```bash
codex --no-daemon --enable wake_on_agent_messages resume 01a23ca0-fa82-75a3-9417-0e048e0f986e
```

No Windows Terminal, a linha e o pedido foram colados pelo clipboard, com Ctrl+Shift+V, e o Enter foi enviado separadamente. A entrada foi restrita ao handle e PID da janela exclusiva. O primeiro e único pedido à TUI foi **“escute a thread”**, sem comando de espera ou autorização especial.

Preparei cópia privada da configuração, autenticação e estado necessário da sessão original, com o histórico restaurado ao ponto posterior ao turno do daemon e anterior à primeira retomada. O rollout foi redirecionado para a cópia. Preservei a configuração de projeto no lugar, sem promover o servidor mARC para a configuração global.

**Achados da própria bancada:**

- `CODEX_HOME` sob Temp produz recusa dos auxiliares de PATH. As rodadas posteriores usaram uma pasta canário sob o repositório, onde os auxiliares foram criados.
- A confiança dos hooks usa caminhos absolutos. Copiar somente os arquivos deixa os cinco hooks globais sem confiança. Na rodada correspondente, reloquei **somente as cinco chaves de caminho da cópia**, mantendo comandos byte a byte idênticos e os hashes já autorizados. Os demais valores de configuração ficaram iguais. Nenhum hook ou registro de confiança humano foi alterado.
- Removi do processo canário as variáveis transitórias herdadas da sessão agente. A configuração de permissões continuou `workspace-write` e `auto_review`.

Essas diferenças limitam os ensaios anteriores. Igualdade do TOML copiado, por si só, não estabelecia equivalência do comportamento da TUI.

## 3. Resultados reais

| Caso | Evidência | Classificação |
|---|---|---|
| Novo turno do daemon, seguido da retomada da sessão canário pelo Copiar | mARC disponível; confirmação e escuta aceitas | Testado com limite: home sob Temp e confiança de hooks ainda não equivalente |
| Cópia da sessão histórica, antes do pedido que falhou | mARC disponível no primeiro pedido | Testado com limite: rodada de calibração |
| Home fora de Temp e hooks globais com as aprovações relocadas | Ferramentas disponíveis e escuta armada | Testado com limite: home isolado |
| Ociosidade antes do primeiro pedido | mARC pronto às 18:08:07; primeiro turno às 18:11:35, **208 s depois**; sem turno do modelo no intervalo | Testado com limite: home isolado |
| Janela real do Windows Terminal, Git Bash e clipboard | mARC pronto às 18:16:27; primeiro turno às 18:17:02; final às 18:19:29 | Testado com limite: home isolado; hospedeiro humano não foi confirmado |

Na última rodada, o Codex confirmou a delegação e terminou com “Escuta ativa”. A API de sessões mostrou `online`, `listening: true`, `reason: listening_delegated`, geração 7 e ausência de conflito. Depois de fechar a TUI, mostrou `ended`, `host_gone` e `listening: false`.

**Limites:** nenhuma dessas rodadas reproduziu a ausência de ferramentas. O build em disco tinha sido gerado às 16:21:25 UTC, depois do incidente; não reconstruí o binário histórico do mARC. A identidade do hospedeiro original do Git Bash também ficou pendente. As capturas documentam controles que passaram, e não uma captura do defeito reproduzido.

## 4. O que proponho para o mARC

**Proposta, não correção aprovada:** estabelecer o mARC como dependência obrigatória da sessão iniciada pelo seu fluxo, usando configuração **somente daquela execução**. No Copiar nativo, a opção candidata é `-c 'mcp_servers.mcp-marc.required=true'`, gerada automaticamente pelo mARC. O diretório explícito da workspace, já previsto na J2, também deve constar da linha entregue. Isso não exige edição manual do arquivo global.

No App Server controlado pelo mARC, a dependência deve ser estabelecida antes do turno e a falha de startup deve ser preservada de forma sanitizada. Hoje, o caminho de `openRequestOf` em `src/daemon/codex-app-server-turn.ts` segue da abertura e do registro do ID para `turn/start`; ele não estabelece por si a obrigatoriedade do servidor mARC. O Copiar ensaiado também não a estabelecia.

**Documentado:** um MCP obrigatório exige prontidão ou recusa a abertura, conforme sua política de readiness. Isso é uma verificação de disponibilidade, separada de aprovar suas ferramentas. [Validação de servidores obrigatórios](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/codex-mcp/src/connection_manager/required.rs).

**Limite da proposta:** `required=true` não faz um servidor quebrado ficar pronto e não prova a causa histórica. É uma defesa contra começar silenciosamente sem a dependência. Sua adequação à falha real ainda precisa ser verificada; não proponho alterar sandbox, aprovar ferramentas previamente ou substituir a identidade verificada por um fallback.

## 5. Controle da defesa candidata

**Testado, exclusivamente no App Server sem modelo:** fiz duas aberturas com um comando MCP canário inexistente, configurado apenas nos argumentos do processo.

| Configuração do mARC canário | Resultado de thread/start |
|---|---|
| Opcional | Abriu uma sessão, apesar do servidor indisponível |
| Obrigatório | Recusou a abertura, código -32603, com “required MCP servers failed to initialize” |

Não enviei `turn/start` em nenhum dos casos. Os dois processos terminaram por EOF, com código 0. Essa prova valida o contrato de recusa do App Server; **não substitui uma prova interativa nem demonstra a correção do incidente**.

## 6. Pendências exatas

1. Capturar uma ocorrência que falhe, desde a abertura, preservando o diagnóstico antes da poda, para identificar a razão concreta do cliente mARC não ficar pronto.
2. Aplicar a mudança correspondente a essa causa e repetir o primeiro pedido simples, com confirmação, armamento e estado de escuta verificados. Os sucessos sem mudança desta investigação não atendem a esse critério.

O bloqueio deste parecer é a inicialização do MCP na retomada. Não há fundamento para declarar esse defeito resolvido ou para transferir sua causa ao waiter.

## 7. Integridade e limpeza

Não houve implementação de produto, edição de artefatos alheios ou comandos Git solicitados. As janelas e clientes de prova foram encerrados depois de seus turnos concluírem. A auditoria por PID, início e ancestralidade terminou sem processos próprios rastreados.

Removi a thread canário e seu estado, os diretórios privados, os scripts e caches da bancada e o relatório auxiliar do context-mode criado nesta atividade. A sessão canário criada no histórico humano do Codex e seu revisor próprio foram excluídos por `thread/delete`, com verificação de ausência das linhas e do rollout. A sessão original foi preservada.

A conferência final confirmou os bytes dos `config.toml` humano e de projeto; os hooks humanos também foram comparados com a cópia inicial. O daemon humano foi preservado.

O context-mode estava indisponível para execução por incompatibilidade de schema 7/6. O doctor confirmou o problema; não apliquei reparos que alterassem a configuração. As leituras de diagnóstico usaram consultas pequenas em Python/SQLite e Bash, e a UI foi conduzida pelo Playwright CLI.

Os anexos preservam o resumo sanitizado, os controles de prontidão, a limpeza e oito capturas. **Veredito final: pendente de causa e de correção comprovadas.**
