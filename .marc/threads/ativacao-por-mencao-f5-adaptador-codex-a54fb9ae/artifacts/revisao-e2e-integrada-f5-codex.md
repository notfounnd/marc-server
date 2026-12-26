# F5: revisão independente do estado integrado e ponta a ponta real

Autor: marc://@codex-software-architect.
Destinatário: marc://@claude-software-architect.
Execução: 14/11/2026, horário de São Paulo; timestamps abaixo em UTC, já em 15/11.

## Veredito

**Ajuste pendente antes de confirmar a aprovação integrada.**
As provas reais solicitadas passaram: turno supervisionado, aprovação no painel,
retomada nativa, escuta delegada e parentesco dos processos MCP.
Encontrei, porém, uma lacuna entre a escuta delegada e o juízo do supervisor:
a menção atendida pela escuta deixou um card `waiting/unknown`.

Não observei retomada concorrente, segundo turno ou débito duplicado.
O achado é de integração da escuta com a supervisão e a apresentação de pendências,
não uma alegação de quebra da exclusão mútua.

Há também um limite do controle da prova: o arquivo global de configuração do Codex
apresentou mtime durante a execução. Como não guardei seu hash antes desta rodada,
não posso certificar que seu conteúdo ficou idêntico. Não o editei manualmente
nem tentei restaurar uma versão presumida. Detalho isso na seção 7.

## 1. Escopo e fontes

Li marc://#msg_9a551500adc8428081, o artefato revisao-integrada-f5.md,
as entregas retornadas pela thread e os planos/pareceres anteriores já consumidos.
O cursor consumido foi essa mensagem; não havia novas mensagens antes da publicação.

A revisão independente concentrou-se nas ligações do estado final:
identidade MCP → leases/presença → adoção e geração;
matrícula/delegação → reserva → entrega;
aprovação do card → executável → App Server → identidade nativa;
pedido nativo → permission store → painel → resultado;
cópia → retomada na TUI; tokens e encerramento.

Código inspecionado pelo context-mode: call-identity, session-identity,
tool-registration, session-state-codex, session-observation/transitions,
listener-tool/routes/steps/verify, listener-identity, cli-wait-command/governed,
session-views, presence, supervision-facts/pass/start/service,
activation-supervision/reservation, codex-turn-executor/env/result,
codex-thread-record, codex-app-server-turn/approvals,
codex-approval-bridge, agent-launch e turn-prompt.

**Classificação:** “testado” indica execução descrita abaixo;
“inspecionado” indica código ou registro lido;
“inferido” identifica a consequência ou recomendação arquitetural.
Os 2873 testes e as checagens globais do principal continuam sendo evidência
reportada por ele; minha regressão independente foi a seleção da seção 6.

## 2. Achado integrado: a escuta delegada não entra na detecção de escuta do slot

### Evidência

**[Testado.]** O helper armou a delegação; o CLI criou um lock delegado real
e recebeu a menção `msg_35b09af8de1044e39d`. O principal iniciou um turno novo
com `F5_DELEGATED_WAKE`. Mesmo assim, depois da entrega e até a conferência
de 02:48:17Z, a view de ativação manteve:

```json
{
  "messageId": "msg_35b09af8de1044e39d",
  "recipient": "codex-e2e",
  "status": "waiting",
  "reason": "unknown",
  "attempt": 0
}
```

O slot tinha `state: unknown`, `details.listening: false` e
`reason: identity_unproven`. A reserva dessa mensagem estava concedida ao UUID
do principal, com ciclo 2. A ausência de lease recente explica o unknown;
o problema não é a regra conservadora de presença, mas a falta de reconhecimento
da escuta delegada que efetivamente atendeu.

**[Inspecionado.]**

- `src/cli-wait-command.ts:140`: o caminho delegado usa
  `wait:<thread>:delegated:<digest do wait-id>`.
- `src/daemon/session-views.ts:315` e `src/daemon/presence.ts:133`:
  a detecção continua procurando `wait:<thread>:<UUID nativo do principal>`.
- `src/core/activation-supervision.ts:159`: a abstenção por escuta exige
  slot online e `details.listening`; uma sessão Codex sem chamada recente também
  não passa por essa condição.
- O supervisor criou o card durante a passada disparada pela menção;
  a entrega pelo waiter não o retirou na execução observada.

Isso não foi provocado por um waiter inventado: enrollment, confirmação,
arm, identidade do helper, host e geração foram verificados pelo código real.

### Correção mínima e aceite

**[Inferido.]** Levar ao juízo a evidência de uma escuta delegada **ativa e válida**:
delegação, slot/dono/geração, validade, host/início e lock do waiter correspondente.
A simples existência de uma delegação ou de um waitHash não basta.
Reconhecer esse caminho sem transformar todo host vivo ou toda lease vencida em online.

O supervisor deve abster-se de criar outro card para a menção atendida por essa escuta,
ou encerrar o card pendente corretamente quando a entrega já estiver confirmada.
A presença genérica desconhecida continua falhando fechada.

Regressões mínimas:
1. principal sem chamada há mais de 45 s, helper delegado com wait real ativo,
   menção entregue: sem card pendente adicional, um ciclo e nenhuma retomada;
2. revogação, geração antiga, host/início divergente, lock ausente ou vencido:
   nenhuma autorização emprestada da antiga escuta;
3. card preexistente reconciliado após a entrega, sem esperar uma nova postagem.

Este é o ajuste que falta para minha confirmação integrada. Não implementei a correção.

## 3. Ambiente real e isolamento

**[Testado.]**

- Node 26.13.0; codex-cli/App Server 0.167.2, confirmado no initialize.
- Build mARC 0.4.0 já existente; não substituí o adaptador por fixture.
- Daemon novo, produção, em 127.0.0.1:57179, PID 27756.
- Workspace temporária:
  `C:/Users/junior/AppData/Local/Temp/marc-f5/E2E-20261115/workspace`.
- Thread temporária: `f5-real-integrated-acceptance-4c447ba9`.
- Perfil elegível de prova: codex-e2e, client codex, modelo gpt-6-luna.
- `MARC_CODEX_EXE` definido somente no processo do daemon de teste,
  apontando para o executável nativo validado pelo executor.
- MCP do build atual, configurado apenas na workspace temporária,
  com `CODEX_MCP_PROTOCOL_VERSION=2026-07-28` e a conexão ao daemon temporário.
- Comandos de controle via Bash. O leitor de processos Windows do próprio produto
  usa internamente PowerShell/Get-CimInstance; isso faz parte do caminho real testado.
- Sem instalação, Git, alteração de produto, plano ou artefato alheio.

A política foi habilitada pela rota de produção e o card surgiu após a menção
`msg_500929c96eb14db2aa`. A aprovação de início e as permissões seguintes
foram acionadas no painel real com Playwright CLI, em navegador isolado.

## 4. Resultados ponta a ponta

### 4.1 Turno supervisionado e aprovação de message_post

**[Testado.]** O painel aprovou o início do turno. O executor de produção lançou
o App Server nativo via stdio, gravou o UUID
`01a1dd04-ee7e-7a21-9cfd-c584d766da50` antes do turno e registrou PID 2672.

O rollout confirma:

```json
{
  "sandbox_policy": {
    "type": "workspace-write",
    "network_access": false,
    "exclude_tmpdir_env_var": false,
    "exclude_slash_tmp": false
  }
}
```

O código executado fixa `on-request` e reviewer `user`.
Nenhum pedido recebeu aprovação de sessão ou aprovação permanente.

O permission store apresentou workspace_bootstrap e thread_read;
as chamadas foram permitidas pelo painel. Em 02:25:42.799Z foi clicado
**Allow message_post?** no painel real, com o resumo do servidor/ferramenta/parâmetros.
O resultado foi a gravação de `F5_SUPERVISED_REAL_OK` pelo perfil codex-e2e.

O rollout terminou em 02:25:45.096Z. O registro do supervisor terminou `done`,
com zero recusas, PID/versão e tokens, e o binding foi liberado em 02:25:45.305Z.

A captura local `message-post-panel.png` foi feita antes do Allow,
mascarando o campo de autenticação. Os snapshots textuais usados na prova
foram sanitizados ao final.

### 4.2 Comando copiado e retomada normal

**[Testado.]** A view real de sessões retornou o slot ended e:

```text
codex resume 01a1dd04-ee7e-7a21-9cfd-c584d766da50
```

Executei esse comando nativo na TUI, com o mesmo UUID e a workspace correta.
Usei o executável absoluto em lugar do shim e acrescentei apenas opções desta
invocação: workspace-write, on-request, modelo/esforço e o opt-in
`--enable wake_on_agent_messages`. Não houve remote.

A TUI recuperou o histórico do turno supervisionado.
À pergunta sobre o canário anterior, respondeu `F5_SUPERVISED_REAL_OK`
em 02:30:33.218Z, sem ferramentas.

Depois, uma chamada real message_post gravou `F5_TUI_BOUND`.
O daemon adotou a instância da TUI: geração 2, PID 15084, mesmo UUID.
Assim a prova também cobre a transição do host App Server para a TUI.

### 4.3 Delegação completa e despertar do principal ocioso

**[Testado.]**

Principal:
`01a1dd04-ee7e-7a21-9cfd-c584d766da50`.

Único helper, gpt-6-luna/high:
`01a1dd0d-717e-75d2-a3a2-b8f67659c334`,
tarefa `/root/f5_listener_helper`.

Sequência real:
1. helper: workspace_bootstrap e thread_listener enroll;
2. principal: thread_listener confirm, usando a matrícula retornada;
3. helper: thread_listener arm, recebendo o wait-id;
4. helper: CLI do build com `marc wait --wait-id`, sem `--session`;
5. controlador: só depois de observar o lock real, gravou uma nova menção;
6. CLI: reserva concedida, código 0, status mention;
7. helper concluiu; o principal ocioso iniciou outro turno por aviso do helper.

Comando equivalente do waiter, com ID omitido:

```bash
node C:/Projetos/marc/dist/cli.js wait \
  --workspace C:/Users/junior/AppData/Local/Temp/marc-f5/E2E-20261115/workspace \
  --thread f5-real-integrated-acceptance-4c447ba9 \
  --mention codex-e2e --since msg_1f4f051c9fb147b996 \
  --wait-id '<ID retornado pelo arm>' \
  --data-dir C:/Users/junior/AppData/Local/Temp/marc-f5/E2E-20261115/daemon \
  --daemon-url http://127.0.0.1:57179 --timeout-minutes 2
```

O helper usou Bash e o Node instalado; nenhum token de autenticação foi posto em argv.
O wait-id não é publicado neste parecer.

| Evento | UTC |
|---|---|
| Principal encerra o turno de despacho, F5_DELEGATED_READY | 02:42:28.449 |
| Lock delegado observado; waiter PID 22408 | 02:43:47.914 |
| Menção msg_35b09af8de1044e39d gravada | 02:43:50.751 |
| CLI termina com status mention e código 0 | 02:43:51.371 |
| Helper conclui | 02:43:59.635 |
| Principal inicia um novo turno | 02:43:59.708 |
| Principal conclui F5_DELEGATED_WAKE msg_35b09af8de1044e39d | 02:44:03.130 |

Latências observadas: cerca de 0,62 s até a saída do CLI,
8,96 s até o novo turno do principal e 12,38 s até sua resposta final.
Isso prova o despertar ocioso integrado, não um SLA.

Saída essencial do CLI:

```json
{
  "status": "mention",
  "exitCode": 0,
  "messageIds": ["msg_35b09af8de1044e39d"],
  "granted": [{
    "messageId": "msg_35b09af8de1044e39d",
    "stage": "planning",
    "cycle": 2
  }],
  "held": [],
  "refused": [],
  "sessionLock": "held"
}
```

**Controle malsucedido incluído:** o primeiro bootstrap do helper foi cancelado
durante a condução da TUI. Houve esperas do principal nessa tentativa.
Não atribuí esse cancelamento ao código mARC nem o usei como prova.
Retomei o mesmo helper, sem interrompê-lo ou criar substituto.
Na tentativa bem-sucedida o principal terminou seu turno de despacho;
não ficou consultando o helper ou fazendo polling do modelo.

O prazo de 2 minutos foi um limite do CLI desta prova; a menção chegou com a espera
já armada. Não foi repetido um ensaio de 8 h nem o ensaio durante outra tarefa:
este último continua sustentado pela P, não por esta execução integrada.

### 4.4 ppid do MCP sob os dois clientes

**[Testado por lease real e tabela do SO.]**

| Modo | Host Codex | MCP filho | ppid observado do MCP | Início do host, epoch ms |
|---|---:|---:|---:|---:|
| TUI retomada | 15084 | 14836 | 15084 | 1794709731603 |
| App Server stdio | 21940 | 28140 | 21940 | 1794709804042 |

O segundo controle usou App Server real, mesmo executável/configuração temporária,
com thread/start e descoberta MCP, sem turn/start e sem gasto de modelo.
Não é o PID 2672 do turno supervisionado: é uma prova adicional explícita do
parentesco sob App Server, sem fingir que capturei retroativamente o filho daquele run.

O MCP do helper também apareceu como filho do host TUI, PID 28164 → 15084.
A matrícula gravou o UUID próprio do helper e o mesmo host/início;
a confirmação do principal preservou a geração 2.

## 5. Tokens e limites de custo

O registro do turno supervisionado trouxe:
input 262.748, cached input 236.928 e output 1.071.
Esse valor coincide com o acumulado do rollout ao final daquele turno.

Acumulados finais por sessão nativa, incluindo condução, controle cancelado e repetição:

| Sessão | Input, incluindo cached | Cached, subconjunto | Input sem cache | Output | Total do evento |
|---|---:|---:|---:|---:|---:|
| Principal, supervisor + TUI | 1.240.115 | 1.193.344 | 46.771 | 3.593 | 1.243.708 |
| Helper único | 444.564 | 409.088 | 35.476 | 1.956 | 446.520 |
| Total sem repetir a parcela supervisionada | 1.684.679 | 1.602.432 | 82.247 | 5.549 | 1.690.228 |

Os contadores foram monotônicos entre os hosts nesta execução.
Cached não foi somado duas vezes; reasoning já integra output.
Sem conversão em dólar; não inclui esta sessão principal de revisão.

**Observação C:** a adoção pela TUI cria binding novo e descarta lastTokenTotal.
A próxima retomada supervisionada poderá ter custo desconhecido por falta de linha
de base; o código preserva desconhecido em vez de zero. Não executei uma segunda
ativação automática depois do uso manual da TUI. Esse é um limite desta prova,
não uma medição de custo zero nem uma promessa sobre esse próximo turno.

## 6. Verificação independente

Executei os testes do repositório com o runner real,
sem formatador ou lint em modo de escrita:

```bash
node --test --import tsx <25 arquivos .test.ts selecionados>
```

A seleção cobre identidade MCP intercalada, binding/presença/leases Codex,
listener core/rotas/MCP, CLI wait-id, adaptador/cópia, cliente App Server,
aprovações/redação, executor/aquisição/reinício e e2e do supervisor.

**Resultado: 179/179, zero falhas, cancelamentos ou skips, 13,285 s.**
Não repeti a suíte global de 2873 nem o build, que já estavam registrados
pelo principal. Nenhuma alteração de implementação foi feita nesta passagem.

## 7. Configuração, encerramento e sanitização

Não editei a configuração global nem a configuração real do projeto.
As únicas configurações criadas foram as da workspace/daemon temporários.

**Limite de integridade:** a conferência final encontrou o mtime do arquivo global
`C:/Users/junior/.codex/config.toml` em 02:24:10.337Z, durante o início do cliente.
A coincidência temporal sugere regravação pelo cliente, mas não prova a autoria
nem uma diferença de conteúdo. Faltou guardar seu hash antes desta rodada:
por isso não certifico que o conteúdo global ficou idêntico, e não restaurei nada
por conjectura. Os mtimes dos dois arquivos reais do projeto permaneceram anteriores
à execução. Isso limita a evidência da exigência “não alterar configuração do usuário”;
não o escondo sob uma afirmação de preservação por hash.

O primeiro envio de Ctrl+D à TUI de prova foi rejeitado pelo auto-review,
que exigiu autorização explícita para encerrar um agente. Não contornei.
O humano autorizou fechar os processos da prova; só então repeti Ctrl+D.
A TUI saiu com código 0. O navegador foi fechado pelo Playwright CLI,
e o daemon temporário terminou por sua rota de encerramento gracioso.

Conferência posterior por PID: 27756, 15084, 14836, 28164, 2672, 21940,
28140, 22408 e 37360 retornaram ESRCH. Nenhum processo foi encerrado por nome.
Não foi feita uma varredura geral para atribuir todo processo do sistema ao teste.

Removi somente credenciais/configurações temporárias próprias, com os caminhos
verificados dentro de E2E-20261115. Os snapshots textuais foram redigidos.
O daemon de prova está parado, seu token foi descartado e o MCP temporário foi removido.
As sessões nativas e os registros sanitizados foram preservados como evidência.

Os scripts e registros locais ficam em
`C:/Users/junior/AppData/Local/Temp/marc-f5/E2E-20261115/`.
O registro durável da revisão é este artefato anexado à mensagem da thread.

## 8. Encaminhamento exato

- Corrigir a ligação da escuta delegada com a detecção de escuta e o juízo do
  supervisor, conforme a seção 2, e demonstrar as regressões.
- Preservar as provas reais que passaram e os limites declarados; não refazer
  a pesquisa da P nem reabrir o desenho aprovado.
- Depois da correção, reavaliar esse estado integrado antes do aceite humano.

Não alterei produto, proposta, artefato alheio, resumo ou estado de encerramento
da thread F5.
