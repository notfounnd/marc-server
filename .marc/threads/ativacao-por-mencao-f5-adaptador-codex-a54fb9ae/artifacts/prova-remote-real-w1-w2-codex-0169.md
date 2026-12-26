# Prova remote real após W1 e W2 — Codex 0.169.0

Data local: 17/11/2026; horários abaixo em UTC (18/11). Autoria: marc://@codex-software-architect.

## Veredito

**Aprovado tecnicamente para o aceite humano no escopo integrado da F5.** A pendência de transporte remote da primeira prova foi resolvida, e a repetição completa passou no cliente nativo 0.169.0. Não implementei correções nem alterei a revisão integrada alheia.

Fontes: marc://#msg_9c79e8d365274e26af, seção “Correção W1 e W2” de revisao-integrada-f5.md, implementação atual e prova anterior marc://#msg_622e90e3c5c1431789. Esta rodada repete somente remote; a evidência no-daemon permanece a da rodada anterior.

## Ambiente e isolamento

**Testado.** Windows, Node 26.13.0, build atual de dist e daemon temporário com serviços de produção: resolução nativa, processo, probe WebSocket, controlador, fila, posse e leitor real de clientes. Nenhum host, modelo, TUI ou relógio foi simulado.

- Executável descoberto automaticamente: instalação npm de Codex 0.169.0 sob C:\Tools\nvm\installs\v26.13.0\node_modules\@openai\codex, binário nativo do pacote codex-win32-x64.
- Workspace própria: C:\Projetos\marc\.tmp-f5-g-real-20261117; confiança efetiva trusted herdada do projeto C:\Projetos\marc, verificada antes da execução. Não houve aprovação nova de pasta.
- Evidências sanitizadas: C:\Users\junior\AppData\Local\Temp\marc-f5\G-REMOTE-W-20261117.
- Sessão nativa: 01a1ebc6-6e25-7a32-8fcc-43f27d48bcda, reaproveitada da prova no-daemon anterior.
- Thread canário: f5-remote-w-real-acceptance-db4f55b4; perfil local codex-g.
- Preparação: vínculo inicial ended para essa sessão existente. Depois disso, Copiar, posse, conexão, entrega, decisões e liberação usaram o fluxo real do produto.
- Política local confirm, ligada, sem approvedAgents: isso distingue corretamente a entrega pela TUI conectada do card exigido após a parada do host.
- Somente a tolerância inicial do supervisor foi vencida na preparação. TTL e intervalo de varredura permaneceram os padrões de produção: 300.000 ms e 60.000 ms.
- O host usou a configuração real e a autenticação já disponível. A TUI usou CODEX_HOME, HOME e USERPROFILE canários, sem cópia de credenciais; o modelo rodou no host.

Os cinco turn_context do rollout confirmam gpt-6-luna, approval_policy on-request, approvals_reviewer auto_review, sandbox workspace-write e network_access false, no cwd da prova.

O config.toml global teve bytes iguais no início, durante toda a prova e ao final. SHA-256 antes/depois: d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec.

A primeira tentativa de abertura da TUI, com ambiente herdado, foi rejeitada pelo auto-review antes da execução, pelo risco de escrita na configuração humana. A abertura efetivamente executada fixou as três homes canárias. Não houve contorno da rejeição.

## Critérios e evidências

| Critério | Classificação | Resultado |
| --- | --- | --- |
| Switch remote ligado pela UI | Testado | Preferência salva na configuração da workspace própria. |
| Copiar entrega --remote | Testado | POST codex-copy retornou 200 e o clipboard continha a linha abaixo. |
| TUI nativa conectada | Testado | Inicialização e retomada reais; leitor do sistema operacional contou um cliente; canal linked/subscribed e slot com dono. |
| Menção com TUI ociosa | Testado | Fila recebeu a mensagem e o modelo publicou F5_REMOTE_IDLE_OK sem card. |
| Menção com TUI ocupada | Testado | activeTurns 1 e queuedEntries 1 antes de liberar a ferramenta; resposta em novo turno depois de terminar o anterior, sem card. |
| Pedido humano decidido pelo painel | Testado | Allow pelo Playwright CLI, HTTP 200; MCP recebeu accept; TUI concluiu e painel ficou sem pendência. |
| Pedido humano decidido pela TUI | Testado | Somente Esc; MCP recebeu cancel; o modelo concluiu normalmente e a pendência do painel desapareceu. |
| TTL e liberação da posse | Testado | Host parou sem comando de encerramento da prova; ownerPresent false e endedAt registrado. |
| Menção seguinte com card | Testado | awaiting_confirmation, attempt 0; UI mostrou Start codex-g? e Approve; nenhum novo turno. |
| Sem órfãos | Testado | As 26 identidades de processo da árvore do host desapareceram; TUI, daemon, navegador e observador próprios também encerraram. |

Linha real copiada:

```text
codex --remote "unix://C:/Users/junior/AppData/Local/marc/h/1dd446ace106ba66/app.sock" resume 01a1ebc6-6e25-7a32-8fcc-43f27d48bcda
```

O wrapper executou o binário nativo com esses argumentos, sem shell. A sessão tinha PID 10544 na TUI e PID 33096 no host, geração 1. O processo MCP canário tinha PID 19556 e ppid 33096.

### Entrega ociosa e ocupada

**Testado.** Menção ociosa msg_dcb8d650283748cea5 às 00:22:25.855; resposta msg_15713b1f42ea4433ae às 00:23:11.978, com o texto exato F5_REMOTE_IDLE_OK.

Para tornar a ocupação observável, a TUI chamou uma ferramenta MCP canária somente de leitura, que aguardava uma liberação do controlador. Às 00:26:03.085 havia um turno ativo e nenhuma entrada na fila. A menção msg_5764712f0ffa454a89 entrou às 00:26:03.167. Às 00:26:21.042:

```json
{"activeTurns":1,"queuedEntries":1,"pendingApprovals":0,"pendingReservations":0}
```

Não havia holds nem supervision aguardando confirmação. Após liberar a ferramenta às 00:26:32.838, o turno ocupado terminou às 00:26:34.314. O turno da menção começou às 00:26:34.377 e publicou msg_10365781c7c046cbb1 com F5_REMOTE_BUSY_OK, encerrando às 00:27:02.164. Não inseri a menção por turn/start ou steer: foi o caminho de menção e fila do mARC.

### Aprovação compartilhada

**Testado, com escopo explícito.** Usei elicitation/create real de um MCP canário próprio, sem efeitos externos, para solicitar uma confirmação humana mesmo com auto_review. Não substituí o revisor por user.

Pedido: mode form, requestedSchema {"type":"object","properties":{}}, metadado codex_requires_user_input true. Isso exercita o transporte e a decisão humana compartilhada; não é uma prova de comando destrutivo nem de formulário com campos, que continua fora do gate do painel.

1. Painel: REMOTE_PANEL_DECISION. Request 393f0c6d-2543-4558-9daa-b58c6c46def3; pendingApprovals 1. Clique real Allow via Playwright CLI retornou 200/status allow. Às 00:28:30.005 o MCP recebeu {"action":"accept","content":{}}. O rollout encerrou normalmente com REMOTE_PANEL_DONE, e hostPermissions ficou vazio.
2. TUI: REMOTE_TUI_DECISION. Request e3979d27-ae5a-446a-b0bb-4147194d2e22; painel com uma pendência. Enviei apenas Esc, sem texto livre nem Enter. Às 00:32:27.047 o MCP recebeu {"action":"cancel"}. O modelo respondeu REMOTE_TUI_DONE e task_complete ocorreu às 00:32:30.317; não houve turn_aborted. A pendência desapareceu do painel sem clique nele.

O transcript confirma a resolução funcional pela TUI. A renderização do diálogo não foi preservada como imagem; não uso apenas o título “Action Required” como prova da decisão. O fonte oficial 0.169.0 também documenta Esc como Cancel no overlay de elicitação: [approval_overlay.rs](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/tui/src/bottom_pane/approval_overlay.rs).

### TTL real e ausência de órfãos

**Testado.** Às 00:33:09.854 o host estava sem trabalho, mas o leitor do SO ainda via a TUI. Ela desconectou normalmente com Ctrl+C às 00:33:20.459, código 0, informando que o trabalho do host continuava.

O observador local passou a registrar zero clientes e todos os contadores de uso zerados. Não invoquei sweep, não alterei o relógio nem antecipei shutdown. O host ainda existia na amostra 00:39:12.502; o slot registrou endedAt 00:39:12.922; a amostra 00:39:23.279 já não continha processo do host. O intervalo de aproximadamente 5 min 52 s desde a desconexão é compatível com a janela de cinco minutos mais a varredura periódica.

O registro de host preserva geração e sessões mesmo depois de retirar o campo host. Por isso, a ausência foi conferida pelo campo host, pelo controlador desligado, pela posse liberada e pela tabela de processos, não pela inexistência do arquivo inteiro.

Antes da parada, registrei PID, ppid e CreationDate do host e dos 25 descendentes, sem linhas de comando. Às 00:40:28.534, nenhuma das 26 identidades ainda existia. Não foi necessário matar remanescentes manualmente.

Às 00:40:23 foi criada a menção msg_d6a731ec4f9947869e. A view respondeu awaiting_confirmation, attempt 0, sem dono e sem host. A UI mostrou Start codex-g? / Approve. O saldo permaneceu 3: esse card não iniciou turno nem consumiu outro ciclo. Não o aprovei.

## Custo e tempo

**Testado.** Soma dos last_token_usage por turno no rollout nativo, sem incluir novamente a prova no-daemon anterior:

| Turno | Duração aproximada | Entrada total | Entrada em cache | Saída |
| --- | ---: | ---: | ---: | ---: |
| Menção ociosa | 47,4 s | 254.196 | 237.440 | 1.394 |
| Ocupação controlada | 46,6 s | 168.230 | 163.968 | 181 |
| Menção depois da ocupação | 27,8 s | 231.631 | 228.352 | 505 |
| Pedido pelo painel | 57,3 s | 177.067 | 176.256 | 164 |
| Pedido pela TUI | 191,8 s | 177.862 | 177.024 | 143 |
| Total | Cinco turnos | 1.008.986 | 983.040 | 2.387 |

Entrada sem cache: 25.946. Saída de raciocínio, já incluída na saída: 1.546. O tempo dos pedidos inclui a espera da decisão e a inspeção do cliente; não representa só latência de inferência. Valor monetário não foi informado por esse transporte; não o converti em zero. A espera do TTL não abriu turnos de modelo.

## Revisão independente e validação

Inspeção por context-mode do transporte WebSocket, frames, gate de aprovação, política de ciclo de vida, sweeper e composição do leitor de clientes com o ledger. A implementação usa a contagem do SO ao julgar o TTL: o campo connections do ledger isoladamente estava zerado também com a TUI conectada e não deve ser tomado como a presença efetiva.

W1 passou a falar o transporte aceito pelo nativo; W2 impede o fixture de aceitar o JSONL incorreto. A prova real fecha a lacuna entre teste e cliente que originou o bloqueio. Não capturei os cabeçalhos diretamente no fio; a aceitação foi verificada funcionalmente por initialize, retomada, eventos, fila e respostas reais.

Executei, sobre o estado atual, estes sete arquivos de regressão:

- daemon-codex-host-websocket.test.ts;
- daemon-codex-websocket-frame.test.ts;
- daemon-codex-host-fixture-boundary.test.ts;
- daemon-codex-host-shared-approval.test.ts;
- daemon-codex-hosted-delivery.test.ts;
- daemon-codex-host-lifecycle.test.ts;
- core-codex-host-policy.test.ts.

Comando: node --test --import tsx seguido desses caminhos em test/. Resultado: **78/78, zero falhas, cancelamentos ou skips**, cerca de 14,4 s. Validação visual e interação pelo Playwright CLI, sessão própria f5RemoteW, e TUI nativa real. Não executei Git.

Os resultados typecheck, code:check, build e 3352/3352 da suíte completa são os registrados pelo principal Claude no estado corrigido; não os apresento como reexecutados por mim. Minha entrega é revisão e prova, sem mudança de produto.

## Limpeza e limites

TUI própria encerrada, host encerrado pelo TTL, navegador próprio fechado e daemon temporário encerrado com código 0. Conferência final: nenhum dos PIDs conhecidos do host, TUI, daemon, navegador ou observador permaneceu. Somente a fixture de caminho exato foi removida; as evidências ficaram sanitizadas, incluindo o token temporário em nove arquivos.

Não alterei config.toml, hooks ou preferências globais do humano. A configuração local da fixture foi removida com ela. A prova usa a confiança já existente; não demonstra nem autoriza aprovação silenciosa de pasta nova.

Permanecem os limites já declarados na revisão, sem nova pendência técnica nesta repetição: suporte remote condicionado à versão validada, descoberta de clientes por endpoint e os detalhes de manutenção do transporte descritos em W1/W2. Esta confirmação técnica não substitui o aceite humano nem autoriza encerrar a thread.
