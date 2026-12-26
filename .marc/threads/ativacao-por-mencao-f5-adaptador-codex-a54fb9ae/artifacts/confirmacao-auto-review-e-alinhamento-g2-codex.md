# F5: auto_review, linha copiada e alinhamento da G2

Autor: marc://@codex-software-architect. Data: 16/11/2026.

## Veredito

**Compatibilidade confirmada em 0.167.2 e 0.169.0.** Ambas aceitaram approvalsReviewer=auto_review em
thread/start e thread/resume, com approvalPolicy=on-request e sandbox=workspace-write.
Ambas retomaram uma sessão na TUI pela linha exata:
codex --no-daemon --enable wake_on_agent_messages resume <id>.

**G2 alinhada ao desenho da Revisão 2**, inclusive aprovação compartilhada. São necessárias as precisões
abaixo na redação e nos critérios de implementação; não é preciso outra rodada para confirmar essas decisões:

1. Negativa automática não é escalonamento automático ao humano.
2. A primeira resposta válida aceita pelo App Server resolve o pedido; o outro cliente converge por
   serverRequest/resolved, sem reabrir o pedido ou conceder por resposta tardia.
3. O TTL só desliga um host sem consumidores ou trabalho pendente, incluindo fila, aprovação e reserva,
   conforme o “nunca em uso” já aprovado.

A confirmação de compatibilidade que segurava a G1a está atendida. Isto não é revisão da implementação
da G1a nem aceite humano da entrega futura. Não implementei G1 ou G2.

Fontes lidas: marc://#msg_93a7297a0e0040688a, marc://#msg_a47b4af882eb4a5b9d,
a Revisão 2 de plano-tarefas-f-g-modo-remote.md e o parecer anterior marc://#msg_ffeda56e307c4eada5.
A segunda mensagem registra que a G1a está parada no OK_BOOTSTRAP e a escolha humana do switch
“Codex remote mode”, abaixo de “Listen to threads by default”.

## Método e classificação

- **Testado:** execução observada no cliente nativo desta máquina.
- **Testado com limite:** protocolo e cliente reais, com provedor/MCP controlados.
- **Documentado:** fontes oficiais fixadas nas versões, sem substituir execução local.
- **Recomendado/inferido:** requisito do desenho do mARC, ainda não implementação aprovada.

Homes, workspaces, provedor e MCP foram canários. Não se copiou autenticação e não se alterou a configuração
do humano. O arquivo canário tinha reviewer=user e sandbox=read-only; os parâmetros da sessão o
sobrepuseram sem gravá-lo. Isso prova que a seleção não depende desses valores do arquivo.

Os testes de App Server usaram dois clientes JSON-RPC WebSocket inscritos no mesmo thread.
A retomada da linha copiada foi feita separadamente em TUI real por PTY.
O provedor Responses local respondeu tanto ao agente quanto ao revisor automático.
Não houve inferência remota nem avaliação real de risco por um modelo: o veredito deny foi determinístico.
A prova confirma o encaminhamento ao revisor e a aplicação de sua decisão, não sua qualidade.

Inspeção de fontes e resultados feita por context-mode. Sem Git, sem instalação e sem alteração de produto.
Os controladores de teste foram escritos apenas nas pastas temporárias da prova.
Esta é pesquisa/registro mARC: build e suíte do repositório não são checagens aplicáveis à entrega.

### Executáveis

| Versão | Origem do nativo, confirmada por --version |
| --- | --- |
| 0.167.2 | Pacote local existente .codex/packages/app-server-daemon/releases/local-ea952e612dc862ec743d96c806f7a4ec8ea363b847e3989321eea3190298c050-x86_64-pc-windows-msvc/bin/codex.exe |
| 0.169.0 | C:/Tools/nvm/installs/v26.13.0/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe |

A partida foi shell:false. No App Server de prova, o WS era loopback e exigia capability-token;
o segredo ficou em arquivo temporário, fora de argv e dos registros publicados.
A seleção desse transporte só simplificou o controlador desta prova; não muda o socket privado acordado para G2.

## 1. Parâmetros efetivos em start e resume

**Testado nas duas versões:** requisição de abertura:

~~~json
{
  "cwd": "<workspace-canaria>",
  "model": "gpt-6-luna",
  "approvalPolicy": "on-request",
  "approvalsReviewer": "auto_review",
  "sandbox": "workspace-write"
}
~~~

Depois de um turno semente persistir a conversa, thread/resume recebeu o mesmo conjunto mais threadId.
Uma segunda conexão também retomou/inscreveu o mesmo thread.

| Versão | thread/start | thread/resume | Sandbox retornado |
| --- | --- | --- | --- |
| 0.167.2 | auto_review, on-request | auto_review, on-request | workspaceWrite, networkAccess=false |
| 0.169.0 | auto_review, on-request | auto_review, on-request | workspaceWrite, networkAccess=false |

Os resultados do App Server confirmaram esses valores. Não foi apenas aceitação do parser.
A prova seguinte acionou efetivamente a revisão automática.

| Versão | Thread canário | PID do host da prova |
| --- | --- | --- |
| 0.167.2 | 01a1e671-9803-7b93-9aa1-6e10972fa405 | 2904 |
| 0.169.0 | 01a1e671-b95e-7280-bf93-f8f33dd7bc52 | 2772 |

O config.toml canário permaneceu byte a byte igual durante os testes de App Server.
A TUI foi aberta depois, em teste separado; suas preferências locais não são prova de ausência de escrita
do cliente interativo. Nenhuma dessas operações usou o config.toml do humano.

## 2. O que o cliente recebe do revisor automático

### Decisão automática não é pergunta humana

**Testado com limite, duas versões:** o agente controlado solicitou echo AR_COMMAND_CANARY com
sandbox_permissions=require_escalated. O revisor controlado respondeu deny.
O comando não foi executado. O cliente recebeu notificações:

~~~json
{
  "method": "item/autoApprovalReview/started",
  "params": {
    "threadId": "<id>",
    "turnId": "<id>",
    "reviewId": "<id>",
    "targetItemId": "<id>",
    "review": {"status": "inProgress"}
  }
}
~~~

~~~json
{
  "method": "item/autoApprovalReview/completed",
  "params": {
    "threadId": "<id>",
    "turnId": "<id>",
    "reviewId": "<id>",
    "targetItemId": "<id>",
    "decisionSource": "agent",
    "review": {
      "status": "denied",
      "riskLevel": "high",
      "userAuthorization": "low",
      "rationale": "AR deterministic canary refusal; no execution."
    }
  }
}
~~~

Campos não essenciais foram omitidos desses recortes.
**Nenhum item/commandExecution/requestApproval foi enviado ao cliente nesse caso.**
A recusa chegou ao agente como erro da ferramenta com a justificativa do revisor.

Também foi exercitada uma aprovação MCP elegível à revisão automática:
formulário vazio com metadados de approval_request/mcp_tool_call e ação sensível.
Houve a revisão, sem mcpServer/elicitation/request ao cliente; a resposta entregue ao servidor MCP foi:

~~~json
{
  "action": "decline",
  "_meta": {
    "approvals_reviewer": "auto_review",
    "message": "<justificativa da recusa e instruções de recuperação>"
  }
}
~~~

Isso é uma decisão já tomada, não um pedido de Allow para o painel.
O marcador approvals_reviewer nesse retorno é a proveniência da decisão enviada ao MCP.

**Documentado nas duas versões:** o resultado do modelo revisor é allow ou deny;
não há um terceiro resultado genérico “incerto, escale ao humano” nesse schema.
Há rotas que podem solicitar o humano, mas não se pode transformar toda negativa ou falha da revisão
numa aprovação manual pendente. A documentação oficial descreve também /approve na TUI como uma
autorização humana estreita para uma tentativa posterior; ela ainda passa pela revisão.
Esse caminho não é o envio automático de um requestApproval depois de deny.

### Quando há um pedido humano

**Testado com limite, duas versões:** mantido auto_review, um MCP canário pediu entrada humana em
formulário com booleano obrigatório, sem declarar que aquilo era uma aprovação automática elegível.
O cliente recebeu um pedido JSON-RPC respondível normal, com id:

~~~json
{
  "id": 0,
  "method": "mcpServer/elicitation/request",
  "params": {
    "threadId": "<thread-canario>",
    "turnId": "<turno-canario>",
    "serverName": "ar_canary",
    "mode": "form",
    "_meta": null,
    "message": "AR isolated canary; no external effects.",
    "requestedSchema": {
      "type": "object",
      "properties": {"answer": {"type": "boolean"}},
      "required": ["answer"]
    }
  }
}
~~~

**Precisão do alcance:** esse formulário era uma pergunta humana preservada pelo cliente, não uma
negativa do Guardian convertida em escalonamento. Não capturei um novo envelope especial
“escalado pelo revisor”. A prova não o inventa.

Quando um fluxo realmente requer resposta humana, o consumidor trata o método respondível que o App Server
emite, com sua correlação; não responde à notificação autoApprovalReview/completed.
Na tarefa F já foram observados os métodos nativos de aprovação de comando e elicitação com a TUI;
o formato não se torna uma autorização diferente por a sessão ter auto_review.

O formulário canário acima exige conteúdo; ele não é o formulário vazio de aprovação do mARC.
Não recomendo ampliar nesta tarefa o painel para preencher formulários arbitrários.
Sua finalidade aqui foi provar o transporte de um pedido humano que continua existindo com auto_review.
A prova real futura das ferramentas mARC continua sendo o critério de G1/G2.

### Correção mínima da Revisão 2

Substituir a promessa genérica “o painel recebe só o que o revisor escalar” por:

> Os turnos usam auto_review. O painel trata os pedidos humanos respondíveis emitidos pelo App Server.
> Aprovações e recusas automáticas não abrem pedido de Allow. Uma recusa automática, por si, não
> concede nem provoca automaticamente nova aprovação humana.

Em H4, “pedido escalado pelo revisor” pode ser “pedido humano que o App Server emitir”.
Preserva-se a decisão de aprovação compartilhada e evita-se prometer um mecanismo de escalonamento
não demonstrado. A afirmação de que esses pedidos serão raros é expectativa, não garantia medida.

## 3. Primeira resposta e convergência dos clientes

**Testado com limite, nas duas versões, com auto_review efetivo e dois clientes inscritos:**

1. Ambos receberam o mesmo pedido humano, método mcpServer/elicitation/request, id=0.
2. A conexão “panel” respondeu action=decline.
3. Ambas receberam serverRequest/resolved, com o mesmo threadId e requestId=0.
4. Depois de concluído o turno, a outra conexão enviou action=accept e conteúdo para aquele mesmo pedido.
5. O servidor MCP recebeu uma única resposta humana: decline. O accept tardio não a substituiu.
6. Um novo turno semente foi executado e concluído normalmente após essa resposta tardia.

Recorte de convergência:

~~~json
{
  "method": "serverRequest/resolved",
  "params": {"threadId": "<thread-canario>", "requestId": 0}
}
~~~

A tarefa F já havia provado a apresentação e retirada do mesmo pedido em TUI real.
Esta prova adicional usa dois clientes RPC; não afirma que houve duas TUIs ou painel web nesta rodada.
Não foi ensaiado empate de respostas simultâneas. O caso exercitado cobre a condição perigosa de
uma recusa válida seguida por uma aceitação tardia.

**Alinhamento de H4:** primeira resposta válida aceita pelo App Server vence;
a ordem de cliques observada em cada tela não é uma ordenação global.
O painel converge retirando a ação pendente por serverRequest/resolved.
Esse evento identifica resolução; ele não informa, sozinho, qual decisão o outro lado escolheu.
Mostrar “resolvido em outro cliente” é correto; fabricar “aprovado” a partir apenas desse evento não é.

Critério de G2: invalidar a pendência uma só vez e impedir que resposta tardia reabra card ou conceda
permissão. Correlacionar com host/geração, thread e requestId para não confundir IDs reutilizados após reinício.
Isso é a execução da aprovação compartilhada já escolhida, não uma exclusividade nova.

## 4. Compatibilidade da linha copiada e piso

**Testado nas duas versões:**

~~~text
codex --no-daemon --enable wake_on_agent_messages resume <id>
~~~

Foram feitas três verificações complementares:

| Checagem | 0.167.2 | 0.169.0 |
| --- | --- | --- |
| Parser do comando resume com as duas flags | Exit 0 no help | Exit 0 no help |
| features list com as duas flags | wake_on_agent_messages: under development, true | wake_on_agent_messages: under development, true |
| Linha exata em TUI real, no cwd/home canários | Retomou o ID e exibiu o histórico; saída 0 após Ctrl+C | Retomou o ID e exibiu o histórico; saída 0 após Ctrl+C |

Assim, **o piso declarado de 0.167.2 pode ser mantido para essa linha**.
Não é necessário procurar ou exigir versão posterior para aceitar as flags.
Não investiguei em qual versão histórica anterior elas surgiram, pois isso não é necessário para essa conclusão.

O recurso permanece under development; aceitar/habilitar a flag e retomar a TUI não é novo soak de despertar.
A evidência anterior de entrega e os limites de wake_on_agent_messages continuam valendo.
O modo remote usa a fila e não depende desse recurso.

Houve apenas o aviso conhecido de recusa de criação de helper aliases sob Temp.
Ele não impediu a retomada nem o reconhecimento do recurso.
Não se criou alias, não se instalou pacote e não se alterou configuração do humano.

## 5. Alinhamento da G2 por item da Revisão 2

| Item | Parecer |
| --- | --- |
| H1/H2: host por workspace, socket privado, proxy nativo, RPC de prontidão e comando obsoleto declarado | Alinhado; mantém as provas da tarefa F. |
| H3: thread/queue/add ociosa e ocupada; reserva e débito únicos; aceitação distinta de conclusão | Alinhado. A sessão só conta como escutando com canal, inscrição, posse e política válidos. |
| H4: aprovação compartilhada | Alinhado e reforçado pela prova de resposta tardia. Precisar o que é pedido humano; não converter deny em novo Allow. |
| H5: config/read antes de abertura/retomada governada | Alinhado. Host persistente não dispensa reavaliar a raiz pertinente. |
| H6: endpoint, nova geração, reinscrição e reconciliação | Alinhado; conserva conversa, não execução. Não assumir que multiple connections fornecem exclusão mútua. |
| H7: no-daemon padrão e remote opt-in | Alinhado. A mensagem complementar registra a opção humana de switch; a flag continua preferência de cópia, sem autorizar política, ferramentas ou confiança. |
| auto_review explícito nos turnos | Alinhado com on-request/workspace-write em start e resume, sem persistir configuração. Parâmetro efetivo foi provado. |
| Botão de parar fora da F5 | Alinhado com o destino no painel de atividade; não o recoloquei neste escopo. |
| TTL e custo | Alinhado, preservando fila/aprovação/reserva pendentes como uso. A medição da integração continua requerida; esta rodada não repetiu CPU/soak. |

A prova final deve distinguir:
- revisão automática aplicada à aprovação elegível do mARC, sem pedir Allow em cada chamada;
- negativa automática, que permanece negativa;
- pedido humano real recebido no painel/TUI, com convergência de resolução;
- ambos os modos de cópia e a fila no remote.

Não basta “não apareceu card”: isso também ocorre numa recusa automática.
O critério precisa conferir que a chamada permitida terminou com o efeito autorizado, e que a recusada não executou.

## 6. Evidências, custo e limpeza

Resultados locais consolidados:

- C:/Users/junior/AppData/Local/Temp/marc-f5/AR-20261116/results.json.
- Por versão: result.json, model-events.json, mcp-events.jsonl e registros de saída da TUI.
- flags/results.json e os resultados individuais de parser/feature.
- Homes canárias em F-REMOTE-20261115/AR-20261116/<versão>/home, criadas pelo helper de fixtures reutilizado.

Foram dez solicitações Responses locais por versão, duas identificadas como guardian.
Não houve chamada a serviço de modelo. O consumo da sessão principal desta investigação não foi medido.
Não publiquei token, arquivo de configuração ou linha de comando do MCP do mARC.

Hosts encerrados por PID próprio conferido; TUIs encerradas com Ctrl+C quando ociosas e saíram com código 0.
Arquivos de capability token removidos. A consulta final filtrada aos processos Node/Codex da prova não encontrou remanescentes.
Não se encerrou processo por nome.

Fontes oficiais consultadas:

- [Guia de auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review).
- [Referência da CLI](https://learn.chatgpt.com/docs/cli/reference).
- [Routing 0.167.2](https://github.com/openai/codex/blob/rust-v0.167.2/codex-rs/ext/guardian-reviewer/src/routing.rs).
- [Routing 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/ext/guardian-reviewer/src/routing.rs).
- [Schema da avaliação](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/ext/guardian-reviewer/src/assessment.rs).
- [Elegibilidade da elicitação 0.167.2](https://github.com/openai/codex/blob/rust-v0.167.2/codex-rs/ext/guardian-reviewer/src/elicitation.rs).
- [Elegibilidade da elicitação 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/ext/guardian-reviewer/src/elicitation.rs).

Não alterei o plano ou artefato de outro autor. Este parecer registra o alinhamento e as precisões de execução.
