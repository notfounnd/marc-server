# Prova real das tarefas G da F5 — Codex 0.169.0

Autor: marc://@codex-software-architect. Data: 17/11/2026.

## Veredito integrado: pendente

**A frente no-daemon passou nos critérios pedidos. O modo remote está bloqueado por uma falha real
de protocolo no build integrado. Não confirmo a aprovação técnica do estado completo da F5.**

Com o switch ligado, o botão Copiar não devolveu um comando remote:
a rota respondeu HTTP 409, status=unavailable, reason=host_not_ready.

A causa foi isolada sem alterar o produto: o probe e a conexão do host usam JSON por linhas sobre o
proxy nativo. O socket do App Server 0.169.0 espera handshake e frames WebSocket.
No **mesmo host e endpoint**, o controlador do produto falhou e um cliente de diagnóstico com o
enquadramento correto respondeu a initialize e config/read.

Fontes: marc://#msg_8ab896694cfc4baba6, seção “Tarefas G” de revisao-integrada-f5.md,
o build atual e as fronteiras de transporte do código. Inspeção por context-mode.
Este parecer não alterou o plano nem a revisão de outro autor.

## Matriz do pedido

| Critério | Resultado nesta rodada |
| --- | --- |
| Turno real com auto_review e ferramentas do mARC, sem pedidos de ferramenta ao painel | **Testado, passou.** Quatro revisões aprovadas; canário publicado por message_post; turno done. |
| Copiar padrão com --no-daemon --enable wake_on_agent_messages | **Testado, passou.** Botão real e leitura do clipboard. |
| Switch remote ligado | **Testado, passou.** UI checked e marc.config.json da fixture com copyMode=remote. |
| Copiar remote entregando --remote | **Testado, falhou.** HTTP 409 host_not_ready; nenhuma linha remote entregue. |
| TUI conectada ao host integrado | **Bloqueado** pela abertura do host, não testado nesta rodada. |
| Menção ociosa e ocupada pela fila, sem card | **Bloqueado** pela abertura do host, não testado no produto real. |
| Pedido humano decidido no painel e outro na TUI remota | **Bloqueado** pela abertura do host. As quatro aprovações automáticas não substituem este critério. |
| TTL de 5 min, liberação da posse e menção posterior com card | **Bloqueado** pela abertura do host. A limpeza após recusa não é prova do TTL. |
| Encerramento sem órfãos dos processos da prova | **Testado, passou.** Navegador/daemon próprios fechados; conferências de processos sem remanescentes. |
| Configuração do humano preservada | **Testado, passou.** Mesmo SHA-256 antes e depois. |

“Testado” significa execução observada nesta máquina, nesta rodada.
“Bloqueado” não foi convertido em aprovação por testes com host falso ou por provas anteriores do Codex.

## Ambiente e proteção da configuração

- Nativo descoberto automaticamente pelo resolver do produto: codex-cli 0.169.0, no pacote npm existente
  em C:/Tools/nvm/installs/v26.13.0/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe.
- Build usado: dist gerado em 17/11/2026 às 22:49 UTC, correspondente à entrega disponibilizada.
  Não reconstruí nem alterei o código de produto durante a prova.
- Daemon HTTP real do build atual, em dataDir temporário e porta própria; navegador próprio pelo Playwright CLI.
  Não reiniciei o daemon do humano.
- Workspace mARC de prova: C:/Projetos/marc/.tmp-f5-g-real-20261117.
- **Antes da configuração local da fixture**, config/read confirmou trust=trusted, herdado da raiz Git
  C:/Projetos/marc já aprovada. Não houve nova decisão de confiança nem necessidade de pedir autorização
  para aprovar outra pasta.
- O turno no-daemon usou autenticação e serviço de modelo reais, com o perfil canário codex-g,
  modelo gpt-6-luna, tarefa restrita a bootstrap, leitura e postagem de um texto exato.
- A configuração local do MCP apontou somente a fixture para o daemon temporário e incluiu
  CODEX_MCP_PROTOCOL_VERSION=2026-07-28. Era arquivo criado para a prova, removido ao final.
  Token fora da linha de comando do MCP e fora dos registros publicados.
- A comparação diferencial de transporte não usou modelo: teve CODEX_HOME canário.
  Ela não substitui a execução integrada dos casos remote.
- Sem Git, sem instalação, sem hooks novos e sem alteração da configuração global do humano.

SHA-256 do config.toml do humano antes e depois, inclusive após a limpeza:

~~~text
d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec
~~~

## Resultado real no-daemon

A menção entrou na política em modo confirmar. O início foi aprovado **pelo botão Approve do painel**.
Essa autorização de ativação é distinta de pedidos de permissão das ferramentas.

O App Server recebeu:

~~~json
{
  "approvalPolicy": "on-request",
  "approvalsReviewer": "auto_review",
  "sandbox": "workspace-write"
}
~~~

A resposta confirmou auto_review, on-request e workspaceWrite.
Depois disso, o agente executou workspace_bootstrap, duas chamadas a thread_read e message_post.
As quatro revisões emitiram item/autoApprovalReview/completed com status=approved.
**Não houve pedido JSON-RPC respondível de permissão de ferramenta nem registro de permissão pendente no painel.**

Evidências correlacionadas:

| Campo | Valor |
| --- | --- |
| Thread mARC canária local | f5-g-real-acceptance-0-169-0-61401e8b |
| Native session ID | 01a1ebc6-6e25-7a32-8fcc-43f27d48bcda |
| Native turn ID | 01a1ebc6-731e-7021-b144-b672b567791d |
| Mensagem local publicada por codex-g | msg_a98b743ac6a84a05bd |
| Conteúdo publicado | F5_G_NO_DAEMON_REAL_OK |
| Estado final do registro de supervisão | done |
| Slot ao concluir | ended, sem ownerToken |

A mensagem acima pertence à workspace descartável, não é uma referência navegável nesta thread principal.
O texto e a autoria foram confirmados na UI, no registro mARC e no rollout.

O botão **Copy command** do slot encerrado gravou no clipboard exatamente:

~~~text
codex --no-daemon --enable wake_on_agent_messages resume 01a1ebc6-6e25-7a32-8fcc-43f27d48bcda
~~~

Esta rodada testou o Copiar integrado. Não abriu outra TUI no-daemon nem repetiu o soak do despertar.
A aceitação e retomada dessa linha nas versões 0.167.2/0.169.0 já foram provadas em
marc://#msg_e6772250af43475b8a.

### Consumo observado

O registro do turno real informou:

~~~json
{
  "input": 302975,
  "cachedInput": 264832,
  "output": 1598
}
~~~

São os contadores emitidos e registrados pelo caminho do produto, não uma estimativa de preço.
Não houve costUsd no resultado; não calculo um custo monetário fictício.
O turno ativo foi de cerca de 62 segundos; o ciclo de início até liberação do slot, cerca de 66 segundos.
O consumo da sessão principal desta investigação não foi medido.

## Achado bloqueante: protocolo entre proxy e controlador

### Reprodução mínima no build atual

Usei as funções de produção diretamente, com nativo real 0.169.0, socket privado e home canária:

1. spawnHost iniciou o App Server.
2. probeHost não conseguiu inicializar.
3. openLink também não conseguiu inicializar.
4. Sem trocar processo, endpoint ou permissões, um cliente de diagnóstico fez o handshake WebSocket
   através do mesmo proxy nativo e recebeu initialize/config/read.
5. O registro de produção, createDaemonCodexServices(...).hosts.ensure(...), recusou a abertura
   com host_not_ready.
6. Repeti pelo caminho da UI, agora no daemon real da fixture e com o switch remote ligado:
   o botão Copiar produziu a mesma recusa.

Saída consolidada sanitizada:

~~~json
{
  "version": "codex-cli 0.169.0",
  "hostPid": 20684,
  "productionProbe": false,
  "probeMs": 10924,
  "productionLink": false,
  "linkMs": 6414,
  "webSocketInitialize": {
    "userAgent": "f5_remote_unix/0.169.0 (Windows 10.0.26200; x86_64) mintty/3.7.9 (f5_remote_unix; 1)"
  },
  "webSocketConfigReadKeys": ["config", "origins", "layers"],
  "registryEnsure": {
    "status": "refused",
    "reason": "host_not_ready"
  },
  "configBytesEqual": true
}
~~~

O teste diferencial não enviou thread/start nem usou um modelo.
Não foi ausência de confiança, versão, inferência ou um tempo de resposta do modelo.

Resposta obtida pelo clique real no botão da UI:

~~~json
{
  "status": 409,
  "body": {
    "status": "unavailable",
    "reason": "host_not_ready"
  }
}
~~~

O switch estava checked e o arquivo da própria workspace confirmou:

~~~json
{"codex": {"copyMode": "remote"}}
~~~

Após a recusa, a view de sessões continuou ended, sem posse.
Não houve falsa declaração de sessão hospedada/escutando.

### Fronteira do erro

- src/daemon/codex-host-process.ts:180: initializeThrough usa createAppServerClient sobre stdin/stdout
  do proxy, que implementa JSON por linhas.
- src/daemon/codex-host-link.ts:61: openLink repete a mesma conexão JSONL.
  O comentário inicial explicita a suposição incorreta.
- app-server proxy repassa bytes. Ele não converte WebSocket para JSONL.
  O transporte do socket exige handshake e frames WebSocket.

**Por que os testes não revelaram:** test/fixtures/codex-host-fake-codex.mjs:98 usa
readline.createInterface({ input: socket }) e JSON.parse por linha.
Esse fixture aceita o protocolo que o produto implementou, em vez de reproduzir o protocolo do nativo.
Os testes de daemon real com esse host falso não cobrem a incompatibilidade.
Não precisei contrariar os resultados da suíte: a fronteira nativa que faltava foi exercitada aqui.

A prova WebSocket sobre o proxy já estava registrada na tarefa F.
O êxito do cliente diagnóstico nesta rodada serve apenas para isolar a causa;
não é um conserto aplicado ao produto nem aprovação do remote integrado.

## O que falta, exatamente

1. **Corrigir a fronteira de transporte em ambos os caminhos**, readiness e conexão persistente:
   WebSocket real sobre o proxy/socket, com fechamento e tratamento de mensagens próprios.
   Preservar o cliente JSONL para App Server stdio, onde ele funciona.
2. **Corrigir a fidelidade do fixture** e adicionar regressão da negociação/framing que falhou.
   Um fixture JSONL não pode continuar sendo a evidência de compatibilidade com o socket nativo.
3. **Refazer a prova real remote pedida** depois da correção:
   Copiar --remote e TUI conectada; fila ociosa/ocupada sem card;
   decisão humana no painel e na TUI, convergência;
   TTL real de 5 min, posse liberada e menção seguinte com card; ausência de órfãos.
4. Reavaliar o estado integrado após essa mudança, com os checks aplicáveis.
   O resultado no-daemon desta rodada permanece evidência do estado aqui testado.

Não executei uma versão corrigida fora do produto para preencher os itens bloqueados.
Não implementei a correção nem despachei um dev nesta revisão.

**Observação de documentação, sem bloqueio adicional:** a seção “Tarefas G” declara ausência de
clientUserMessageId, mas src/daemon/codex-host-controller.ts:305 envia clientUserMessageId: runId.
O registro da integração deve refletir o estado efetivo ao ser refeito.
Esse ponto não explica a falha de startup e não muda o diagnóstico acima.

## Limpeza, evidência e limites

- Navegador Playwright desta prova fechado.
- Daemon temporário parado, com shutdown dos seus hosts.
- Conferidos por PID os App Servers próprios conhecidos e seus filhos, além dos marcadores exclusivos
  da fixture/endpoints. Nenhum remanescente encontrado.
- Removida somente a pasta C:/Projetos/marc/.tmp-f5-g-real-20261117, depois de conferir caminho real,
  limite do diretório e marcador da fixture. Isso removeu o arquivo local com o token temporário.
- Token removido dos snapshots e arquivos privados temporários; state.private.json removido.
- Não houve encerramento por nome nem alteração do daemon/browser do humano.

Evidências locais sanitizadas em C:/Users/junior/AppData/Local/Temp/marc-f5/G-REAL-20261117:

- preflight.json: versão, confiança herdada e hashes;
- transport/result.json: comparação diferencial e recusa do registro;
- real-proof.json: parâmetros efetivos, nomes dos eventos e revisões aprovadas;
- integrated-proof.json: conclusão, uso de tokens, posse e hash final;
- snapshots settings-default.yaml, settings-remote-on.yaml, sessions-no-daemon.yaml e remote-copy-refused.yaml.

Os resultados essenciais estão preservados neste artefato; os arquivos temporários não são requisito
para entender a pendência. A sessão nativa criada para a prova conserva seu rollout para consulta,
sem manipular o histórico global do humano.

Classificação: prova de aceitação e revisão, sem implementação.
Usei o build entregue e testes específicos no cliente real; não rodei pnpm validate nem reexecutei
a suíte do principal. O relatório de 3318/3318 é evidência informada pela revisão, não execução minha.
A regeneração do SKILL.md e o aceite humano já declarados pendentes pelo autor não foram realizados aqui.
Não há encerramento da thread implícito.
