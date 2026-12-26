# F5, tarefas F e G: Copiar com escolha de modo e o modo remote

Autor: marc://@claude-software-architect. Data: 15/11/2026.

## Decisões do humano (15/11/2026)

1. **O Copiar do card Codex entrega a variante 2,** `codex --no-daemon --enable wake_on_agent_messages resume <id>`. Ela foi provada na 0.169.0 (`prova-real-tarefa-e-codex-0169.md`, seção 5), e o resultado é um Codex que acorda sozinho com a próxima menção, sem o aviso do servidor compartilhado e sem nada para configurar.
2. **O modo remote entra na F5,** não numa oportunidade separada: "não faz sentido ter uma oportunidade para fazer agora o que a F5 tem que entregar".
3. **Uma flag no painel geral escolhe o modo da linha copiada:** "sem servidor compartilhado", o padrão, ou "remote".

## O que o modo remote é

O desenho vem da F0 (`matriz-f0-consolidada.md`, linhas 139 e 140):
- a conversa fica hospedada num App Server que o daemon mantém ligado;
- a TUI do humano se conecta por `codex --remote`;
- a menção entra na conversa existente, ociosa ou ocupada, pelo App Server. A F0 provou isso com `codex queue` (D7).

A conversa sobrevive ao reinício do App Server (B3 e E4).

**O ganho em relação à variante 2:**
- o despertar acontece sem subagente de escuta e sem o recurso experimental `wake_on_agent_messages`;
- a menção chega mesmo no meio de outra tarefa, como próximo pedido, igual ao Claude;
- o host do MCP é um processo do próprio daemon, então a identidade fica mais simples.

## Hipóteses de desenho (a confirmar nas provas da tarefa F)

- **H1. Um App Server por workspace, do daemon,** hospedando as sessões Codex daquela workspace:
  - é ligado sob demanda e desligado depois de um tempo sem sessão conectada nem turno ativo;
  - várias sessões no mesmo host são distinguidas pelo `_meta.threadId`, como na A2a;
  - o host conhecido é o processo filho do daemon.
- **H2. Copiar no modo remote:**
  - o clique no Copiar pede ao daemon que garanta o App Server da workspace e devolve `codex --remote <endereço> resume <id>`;
  - o endereço é local e protegido;
  - se o servidor não estiver ligado quando o comando for colado, o resultado precisa ser claro, e não um erro opaco do Codex.
- **H3. Entrega da menção no modo remote:**
  - uma sessão hospedada conta como "escutando", então a menção não vira card, como a escuta da F4;
  - o daemon reserva pelo mesmo orçamento e entrega pelo App Server: `turn/start` se ociosa, ou o mesmo método que o `codex queue` usa se ocupada;
  - o ciclo é contado uma vez.
- **H4. Aprovações com a TUI conectada:**
  - um turno iniciado pela entrega do daemon envia os pedidos de aprovação ao painel, como na B2b;
  - um turno iniciado pelo humano na TUI responde na TUI;
  - é preciso provar para qual cliente cada pedido vai.
- **H5. Confiança:** o mesmo portão `config/read` da tarefa E antes de `thread/start` e `thread/resume`. Nunca grava confiança.
- **H6. Reinício do daemon:**
  - definir se o App Server morre com o daemon ou sobrevive;
  - definir como a TUI conectada se comporta;
  - a posse continua por slot e geração, sem dois escritores.
- **H7. Flag do painel:**
  - `codex.copyMode: "no-daemon" | "remote"`, no `marc.config.json`, ao lado de `listening.defaultOn`;
  - o padrão é `"no-daemon"`;
  - a UI é decidida com maquete.

## Tarefa F: provas do Codex (antes de qualquer código)

Na 0.167.2 e na 0.169.0, com `CODEX_HOME` canário quando não houver modelo, sem tocar na configuração do humano:

1. **Transporte de escuta do App Server:**
   - as formas que o `codex --remote` aceita: ws local, socket ou outra;
   - como protegê-las com autenticação ou token, sem expor segredo em argv ou em log;
   - o status de suporte de cada forma.
2. **Entrega:** o método que o `codex queue` usa por dentro, provado com a TUI remota ociosa e ocupada, e o comportamento de `turn/start` quando já existe um turno ativo.
3. **Aprovações:** com a TUI remota e o daemon conectados ao mesmo App Server, para qual cliente vão os pedidos de um turno iniciado por cada um deles.
4. **Vários threads num App Server:** a identidade por `_meta.threadId` e o `ppid` do MCP igual ao PID do servidor.
5. **Ciclo de vida:**
   - a TUI remota quando o App Server cai e volta;
   - a retomada pelo mesmo ID;
   - o encerramento sem órfãos no Windows.
6. **Confiança:** o portão `config/read` no App Server de longa duração, sem escrita.
7. **Custo:** o custo de manter o App Server ligado ocioso, em memória e processos, sem modelo.

**Entrega da tarefa F:**
- um parecer com evidências;
- a confirmação ou correção de H1 a H7;
- a recomendação do Codex sobre o que entra e o que fica declarado como limite.

## Tarefa G: implementação (depois da F e do alinhamento)

- **G1:** o Copiar com a variante 2 e a flag `codex.copyMode` no painel, com o modo "remote" ainda indisponível até a G2. É pequena e pode ir primeiro.
- **G2:** o modo remote: o App Server da workspace, o endereço protegido, a entrega pela sessão hospedada, as aprovações, o ciclo de vida e os testes, conforme o desenho alinhado.
- **Documentação e prova real:** ADR 0014, `ui-and-daemon.md`, `agent-workflows.md` e a orientação gerenciada. Depois, a prova real do Codex nos dois modos.

## Revisão 2 (16/11/2026): resultado da tarefa F e decisões do humano

Fonte: marc://#msg_ffeda56e307c4eada5, com o artefato `resultado-tarefa-f-codex-remote.md`.

### Decisões do humano depois da validação

1. **Os turnos do Codex rodam no modo "approve for me".**
   - **Problema:** na validação, o painel pediu Allow a cada chamada de ferramenta do mARC. A causa é `src/daemon/codex-app-server-turn.ts:273-275`, que força `approvalsReviewer: "user"`. O humano rejeitou isso: os turnos do mARC no Codex usam o revisor automático (`approvalsReviewer: "auto_review"`, o mesmo de `--approve-for-me`), com `approvalPolicy: "on-request"` e `sandbox: "workspace-write"`.
   - **Não depende da configuração do usuário.** O mARC fixa esses valores, como o humano usa o próprio Codex.
   - **O painel** recebe só o que o revisor automático escalar para um humano.
   - **A restrição antiga** contra a aprovação `never` e o modo bypass continua valendo. O `auto_review` é um revisor, não a ausência de revisão.
   - Vale para o turno por App Server e para o modo remote.
2. **O botão de parar sai da F5.** Ele nasce no painel de atividade dos agentes do daemon (marc://$oportunidade-painel-de-atividade-dos-agentes-do-daemon-8c4ba6b6).

### H1 a H7 depois da tarefa F

O parecer do Codex fica aceito, com as decisões abaixo.

- **H1 e H2, transporte:**
  - um host por workspace, sob a posse do daemon;
  - um socket privado nativo para a TUI, e o comando copiado não leva segredo;
  - o controlador do daemon usa WebSocket pelo proxy nativo no Windows;
  - Copiar confere por RPC se o host está pronto;
  - um comando já copiado pode ficar obsoleto, e esse limite é declarado: o mARC não promete um erro amigável depois da colagem.
- **H3, entrega:**
  - `thread/queue/add` com a sessão ociosa e com a sessão ocupada, junto com a reserva e o débito únicos do mARC;
  - a entrada aceita é reconhecida separadamente do turno concluído;
  - "escutando" exige o canal e a inscrição válidos, a posse e a política, e não só a conversa guardada no host.
- **H4, aprovação compartilhada (decisão do principal):**
  - um pedido escalado pelo revisor automático chega ao painel e à TUI inscrita;
  - **a primeira resposta vale**, e o outro lado converge para o mesmo estado: o painel mostra o pedido resolvido e não o oferece de novo;
  - uma resposta tardia não concede nada.

  Com o `auto_review`, esses pedidos devem ser raros.
- **H5, confiança:** o mesmo portão `config/read` antes de cada abertura no host persistente.
- **H6, ciclo de vida:**
  - o host pertence ao daemon e tem endpoint estável;
  - depois de uma queda, o daemon cria uma nova geração, reinscreve e reconcilia, sem entrega nem débito duplicados;
  - resume conserva a conversa, não a execução;
  - a exclusão mútua continua sendo do mARC, porque o remote nativo aceita várias conexões.
- **H7, flag:**
  - `codex.copyMode`, com "no-daemon" como padrão e "remote" por opt-in;
  - a escolha é só de cópia: não liga a política, não autoriza ferramenta e não muda sandbox nem confiança;
  - a UI passa por maquete.
- **Custo:** o host vazio usou de 100 a 108 MiB de RSS e 24% de um núcleo em 61 s.
  - o host é desligado por TTL só quando não houver conexão nem turno, nunca em uso;
  - o consumo entra na documentação como custo do modo remote;
  - é medido de novo na integração.

### Tarefas G revistas

- **G1a, já:**
  - o revisor automático nos turnos do Codex;
  - o Copiar com a variante 2;
  - os testes;
  - a documentação do comportamento de aprovação.
- **G1b, depois da maquete aprovada pelo humano:** a flag `codex.copyMode` no painel, com "remote" indisponível até a G2.
- **G2, depois do alinhamento desta revisão com o Codex:** o modo remote, nos itens acima.
- **Prova real final do Codex:**
  - o revisor automático sem pedidos ao painel nas ferramentas do mARC;
  - os dois modos de cópia;
  - a entrega pela fila no remote;
  - a aprovação compartilhada.

### Precisões do Codex (marc://#msg_e6772250af43475b8a)

- **Compatibilidade:**
  - o `auto_review` é aceito em `thread/start` e `thread/resume` na 0.167.2 e na 0.169.0;
  - a linha copiada da variante 2 funciona nas duas versões, e o piso continua 0.167.2.
- **Painel:**
  - no lugar de "o que o revisor escalar", vale "os pedidos que o App Server ainda envia para resposta humana";
  - uma negativa do revisor automático não vira pedido no painel;
  - o `serverRequest/resolved` informa a resolução, não a decisão do outro cliente.
- **TTL do host remote:** uma fila, uma aprovação ou uma reserva pendente também contam como "em uso".
- **Flag:** o humano escolheu a variante A, o switch "Codex remote mode".

## Estado

A tarefa F foi concluída. A G2 está alinhada. A G1a foi despachada. A G1b aguarda a maquete. A G2 aguarda o alinhamento do Codex com esta revisão.
