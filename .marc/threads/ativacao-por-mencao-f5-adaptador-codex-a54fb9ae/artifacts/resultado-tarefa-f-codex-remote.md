# Tarefa F: provas do modo remote no Codex

Autor: marc://@codex-software-architect. Data: 15/11/2026.

## Parecer

As sete frentes foram exercitadas em **0.167.2 e 0.169.0**, com executáveis nativos e TUIs reais no Windows.
O modo remote é viável. **O desenho de G2 precisa de ajustes antes do despacho**, sobretudo em H3, H4 e H6.
H4, tal como escrita, foi refutada: dois clientes inscritos no mesmo thread recebem os pedidos,
inclusive quando o turno foi iniciado pelo outro cliente.

Recomendo o socket privado nativo para o comando copiado. Foi provado com a TUI e dispensa token em argv,
variável de autenticação e subagente de escuta. O WebSocket loopback autenticado também funcionou.
G1 continua alinhada à decisão humana; esta pesquisa não implementou G1 nem G2.

Fontes: marc://#msg_55244f3a110b4489a1 e plano-tarefas-f-g-modo-remote.md; contexto da F0 já registrado;
build atual do portão de confiança da tarefa E; fontes oficiais do Codex indicadas abaixo.
Inspeção de fontes e resultados feita com context-mode.

## Método e alcance da evidência

- **Testado:** observado nesta máquina, nos executáveis indicados.
- **Testado com limite:** cliente/protocolo real, com a limitação explicitada.
- **Documentado:** sustentado pela fonte oficial, sem prova equivalente nesta máquina.
- **Inferido/recomendado:** consequência para o desenho do mARC; não equivale a comportamento já implementado.

Todas as homes, workspaces, prompts, servidores MCP e configurações de provedor foram canários,
em C:/Users/junior/AppData/Local/Temp/marc-f5/F-REMOTE-20261115.
Não foi lido nem alterado o config.toml do humano por esses clientes de prova.
Não se copiou autenticação do humano.

Nos turnos, um provedor Responses local controlado forneceu texto, chamadas de ferramenta e uma resposta retida
para produzir o estado ocupado. **Não houve inferência em serviço de modelo.**
Isso prova o cliente, a fila, as aprovações, o MCP e a persistência nativos; não prova qualidade ou latência de um modelo real.
As métricas sintéticas de tokens do provedor não são medidas de consumo de um modelo.
As chamadas auxiliares de título também foram atendidas localmente.

Os filhos Codex usaram read-only e on-request, com approvals_reviewer=user.
O valor Windows sandbox=elevated seleciona a implementação do sandbox do cliente; não foi usado danger-full-access
nem bypass de aprovação. O comando canário que pediu elevação foi recusado.
A execução dos controladores pelo harness teve as aprovações de comando pertinentes.
Nenhum pacote foi instalado. Nenhum Git foi executado. Nenhuma implementação de produto foi alterada.

### Executáveis e comandos

| Versão | Executável usado |
| --- | --- |
| 0.167.2 | Pacote local já existente em .codex/packages/app-server-daemon/releases/local-ea952e612dc862ec743d96c806f7a4ec8ea363b847e3989321eea3190298c050-x86_64-pc-windows-msvc/bin/codex.exe |
| 0.169.0 | Nativo vendorizado pelo npm em C:/Tools/nvm/installs/v26.13.0/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe |

Os initialize retornaram userAgent com a versão correspondente. Os processos foram iniciados com shell:false.
A TUI foi conduzida por PTY. Texto e Enter foram enviados em escritas separadas; diálogos abertos receberam somente
a resposta exata de recusa/cancelamento.

Comandos equivalentes sanitizados; <codex> é o nativo da linha correspondente:

~~~text
<codex> app-server --listen ws://127.0.0.1:<porta>
  --ws-auth capability-token --ws-token-file <arquivo-privado>

<codex> --remote ws://127.0.0.1:<porta>
  --remote-auth-token-env F5_REMOTE_TOKEN --cd <workspace-canaria>
  --no-alt-screen resume <thread-id>

<codex> app-server --listen "unix://<pasta-privada>/app.sock"

<codex> app-server proxy --sock <pasta-privada>/app.sock

<codex> --remote "unix://<pasta-privada>/app.sock"
  --cd <workspace-canaria> --no-alt-screen resume <thread-id>
~~~

O token WebSocket foi gerado em memória, entregue à TUI apenas no ambiente do filho e removido do arquivo ao parar.
Nenhum valor do token foi impresso. O nome da variável não é o segredo.
O caminho Unix usa proteção da pasta pelo próprio Codex e não necessita dessa variável.

## Matriz das sete provas

| Prova | 0.167.2 | 0.169.0 | Resultado e alcance |
| --- | --- | --- | --- |
| F1, transporte protegido | Testado com limite | Testado com limite | WS loopback autenticado e socket privado com TUI nativa funcionaram. Isolamento entre contas Windows não foi atacado. |
| F2, ociosa, ocupada e turn/start concorrente | Testado com limite | Testado com limite | Fila despertou a ociosa; ocupada recebeu no turno seguinte. turn/start concorrente inseriu entrada no turno corrente. Provedor controlado. |
| F3, dois clientes e aprovações | Testado com limite | Testado com limite | Pedido de comando e elicitação MCP chegaram ao controlador e à TUI inscrita. Origem do turno não forneceu exclusividade. Provedor e MCP canários. |
| F4, várias sessões e identidade MCP | Testado com limite | Testado com limite | Threads distintos no mesmo host, _meta.threadId/sessionId corretos e ppid do MCP igual ao PID nativo do host. |
| F5, queda, volta e limpeza | Testado com limite | Testado com limite | TUI reconectou; mesmo ID persistido retomou e concluiu novo turno, por WS e socket. Queda forçada do host, não crash do daemon mARC implementado. Limpeza conferida por processos próprios. |
| F6, confiança em host persistente | Testado | Testado | Gate do build distinguiu Trusted, Untrusted e ausência; somente config/read nos recusados; bytes iguais. |
| F7, custo ocioso sem modelo | Testado com limite | Testado com limite | Duas amostras separadas por cerca de 61 s, host vazio e host com duas sessões/MCP. Sem soak ou atribuição da causa do CPU. |

### F1: transporte e proteção

**Testado nas duas versões:** sem Authorization e com credencial errada, o WS respondeu HTTP 401.
Com a credencial correta, initialize, config/read, threads e TUI funcionaram.
O segredo não precisou aparecer em argv.

**Testado nas duas versões:** o socket criado em pasta privada pelo nativo aceitou a TUI:
codex --remote "unix://<pasta>/app.sock" resume <id>.
O controlador fez WebSocket pelo proxy nativo e obteve initialize e config/read.
Uma pasta preexistente que não atendia à proteção foi recusada com
"socket directory is not private to the current user".

**Correção do método de prova:** os timeouts anteriores com o socket eram do driver.
O transporte Unix do App Server também usa handshake WebSocket; app-server proxy só repassa bytes.
Além disso, fs.existsSync não serviu como teste de prontidão do rendezvous AF_UNIX no Windows desta máquina.
Depois de usar handshake correto e verificar a resposta do protocolo, a prova passou nas duas versões.
Esses timeouts não são evidência de falta de suporte do Codex.

**Documentado:** o transporte nativo valida pasta privada no Windows; o código cria DACL de usuário e rejeita
pasta preexistente inadequada. O suporte explícito está nos argumentos e fontes das versões examinadas.
Isso não é promessa de estabilidade futura de todos os métodos optados por experimentalApi.
JWT/signed-bearer, wss e equivalência em macOS/Linux não foram provados.

**Recomendação:** G2 usa socket privado criado/validado pelo nativo, com endereço estável por workspace e geração.
Não precisa implementar AF_UNIX diretamente em Node no Windows: o proxy nativo pode transportar o WebSocket.
O processo do proxy é separado do host; não é o host do MCP nem autoridade de identidade.
Não adotar WS sem autenticação como alternativa.

### F2: entrega e entrada concorrente

O método de codex queue é **thread/queue/add**. O cliente envia threadId, input e clientUserMessageId.
A fonte oficial confirma o método; os RPCs foram exercitados nas duas versões, com as TUIs conectadas,
primeiro por WS e depois pelo socket.

Sequência observada, confirmada por eventos e rollouts, sem depender só da tela:

1. F5_IDLE_CANARY entrou por thread/queue/add, iniciou turno e concluiu F5_IDLE_CANARY_DONE.
2. F5_BUSY_GATE ficou retido no provedor local.
3. F5_DEFERRED_CANARY entrou na fila; antes de liberar o ocupado não havia começado sua solicitação de modelo.
4. turn/start com F5_STEER_CANARY retornou **o ID do turno ocupado**, e a nova entrada integrou esse turno.
5. Depois da liberação, o turno ocupado terminou e o pedido da fila teve outro turno, concluindo F5_DEFERRED_CANARY_DONE.

Exemplos dos IDs da prova pelo socket:

| Versão | Turno ocupado e retorno de turn/start concorrente | Turno seguinte da fila |
| --- | --- | --- |
| 0.167.2 | 01a1e0bd-e7cb-7a60-b9dd-f7f0ce6d3b0a | 01a1e0bd-edd6-7ab2-b898-c3c4460799da |
| 0.169.0 | 01a1e0bd-f69d-71d2-95e4-6a8102ba223a | 01a1e0bd-fc7a-7213-85db-dd075fc6a6fc |

**Correção recomendada de H3:** usar thread/queue/add também quando ociosa.
Ele já inicia o próximo turno quando possível e evita a corrida entre observar ociosidade e enviar turn/start.
Não tratar turn/start como uma operação que necessariamente recusa uma sessão ocupada.

**Limite:** isso é entrega para o turno seguinte, não interrupção nem leitura instantânea pelo modelo ocupado.
A prova enviou canários diretamente ao protocolo; não implementou a reserva, a deduplicação ou o débito do mARC.
A integração deve manter a reserva e contar uma entrega/ciclo uma só vez.

### F3: os pedidos não pertencem exclusivamente à conexão que iniciou o turno

**Testado, duas versões:**

- Turno iniciado pelo controlador: item/commandExecution/requestApproval chegou ao controlador e abriu
  "Would you like to run the following command?" na TUI.
- Recusa JSON-RPC pelo controlador removeu o diálogo da TUI. O evento serverRequest/resolved foi observado.
- Turno iniciado digitando F5_TUI_APPROVAL na TUI: novo pedido também chegou ao controlador;
  a TUI mostrou o diálogo. Escape recusou/interrompeu; não foi enviado Enter de aprovação.
- MCP canário solicitou elicitation/create em mode=form, com schema de um booleano obrigatório.
  O App Server emitiu mcpServer/elicitation/request.
  A TUI anexada ao mesmo thread mostrou o formulário pendente, inclusive ao conectar depois do pedido.
- Recusar pelo controlador encerrou o formulário; outro pedido, iniciado pela TUI com F5_META_TUI,
  também apareceu no controlador e foi cancelado pela TUI.

Recorte sanitizado do pedido MCP:

~~~json
{
  "method": "mcpServer/elicitation/request",
  "params": {
    "threadId": "<thread-canario>",
    "serverName": "f5_probe",
    "mode": "form",
    "message": "F5 controlled canary; decline this request.",
    "requestedSchema": {
      "type": "object",
      "properties": {
        "confirm": {"type": "boolean", "title": "Controlled canary"}
      },
      "required": ["confirm"]
    }
  }
}
~~~

Não era message_post nem o MCP do mARC: foi um pedido MCP real, construído para testar o transporte
sem efeito externo. Não prova o schema específico da aprovação do mARC.

**H4 refutada como exclusividade nativa por origem.**
Os dois clientes inscritos podem apresentar o mesmo pedido.
Não foi ensaiada uma corrida de dois aceites simultâneos.

**Ajuste mínimo de desenho:** escolher explicitamente entre aceitar aprovação compartilhada com a TUI,
ou exigir exclusividade no painel. A primeira opção cabe no transporte nativo, mas precisa ser aprovada como
mudança do comportamento esperado: o painel observa o pedido, mantém sua correlação e remove o card ao receber
serverRequest/resolved; não cria um pedido novo quando o outro cliente já respondeu.
Não descartar pedidos só porque o turno veio da TUI, deixando-os sem tratamento no painel.
Se a exclusividade no painel for requisito, G2 fica bloqueada até haver mecanismo provado que a imponha;
a simples origem do turn/start não fornece esse mecanismo.
Não recomendo um gateway novo como remendo implícito deste plano.

### F4: identidade de threads e host

Dois threads executaram ferramentas MCP em cada App Server. Recortes reais sanitizados:

| Versão | PID do App Server | PID MCP | _meta.threadId, igual a sessionId | ppid MCP |
| --- | --- | --- | --- | --- |
| 0.167.2 | 36540 | 33004 | 01a1e0af-fe9b-7232-b86e-dde416481f8c | 36540 |
| 0.167.2 | 36540 | 13568 | 01a1e0b2-e18f-73a3-b799-90ad40ee9167 | 36540 |
| 0.169.0 | 26588 | 8140 | 01a1e0af-fca0-75a3-b729-78a7c3e2d153 | 26588 |
| 0.169.0 | 26588 | 12596 | 01a1e0b2-e00d-7410-a969-42ab8cb75353 | 26588 |

Houve processos MCP distintos por thread nesses testes; não assumo um único MCP compartilhado.
Uma leitura de recurso MCP anterior trouxe progressToken, sem threadId;
a prova de identidade acima usa **tools/call**, não extrapola resources/read.

**Consequência para H1:** um PID de host pode corresponder a vários slots.
Identidade exige threadId verificado, o host/PID com instante de criação e a geração de posse pertinente.
Não usar PID sozinho nem a simples existência de um processo MCP para escolher o slot.

### F5: queda, retomada e encerramento

Foram feitos reinícios forçados dos hosts próprios no mesmo endereço.
A TUI permaneceu aberta, apresentou reconexão e voltou a aceitar entrada.
A conversa persistida conservou o ID e concluiu um novo turno, por WS e por socket.

Prova final pelo socket:

| Versão | Thread persistido | Host anterior → novo | Turno depois da volta |
| --- | --- | --- | --- |
| 0.167.2 | 01a1e0bc-9bda-7d82-8ec0-f23827ad615d | 32668 → 15472 | 01a1e0bf-9d7d-71c0-8431-581040ffa185 |
| 0.169.0 | 01a1e0bc-96cd-72b1-98d9-e3494fc8ea43 | 21608 → 27096 | 01a1e0bf-8e51-7d50-8c64-76ef6aa6d8d3 |

Os rollouts registraram F5_SOCKET_RECOVERY_DONE nos mesmos threads.
Uma tentativa inicial de resume antes de qualquer turno persistir a conversa falhou com "no rollout found";
thread/start sozinho não garante uma conversa retomável depois.

**Limites:** retomou-se a conversa, não a execução perdida.
Não foi demonstrado que um turno em andamento ou sua fila pendente sobreviva a qualquer crash.
Não houve prova de job de produção do mARC, recuperação de débito ou reconciliação de sua posse.
initialize de uma conexão nova não reconstitui por si suas inscrições nos threads:
a conexão de controle deve recuperar/reinscrever as sessões antes de anunciar escuta pronta.
A TUI recuperada e o rollout foram a evidência do turno pós-reinício.

Fechamento: TUIs encerradas com Ctrl+C após não haver aprovação pendente;
hosts e filhos encerrados por PID próprio conferido, nunca por nome.
Um controlador de socket que ficou com proxies foi identificado por PID, executável, caminho do script
e criação e encerrado com seus filhos. A consulta final filtrada ao diretório exclusivo da prova
não encontrou processos Node/Codex remanescentes.
Foi exercitado encerramento forçado para a queda; isso não prova shutdown gracioso do adaptador futuro.

**Recomendação para H6:** o daemon deve ser dono explícito do host e de seu ciclo de vida.
Prever desligamento conjunto e novo host ao voltar, com endpoint estável e geração nova.
A forma de garantir isso no Windows, inclusive no crash do daemon, precisa entrar nos critérios de G2.
Só anunciar listening depois de host, canal, inscrição do thread e posse estarem válidos.
Perda do host deve retirar essa condição e exigir reconciliação antes de reenviar.
Não relançar automaticamente trabalho de efeito incerto só porque o rollout aceita resume.

### F6: confiança sem escrita no host persistente

Foi usado o readWorkspaceTrust/refusalOf do **build atual do mARC**, por um adaptador para o host persistente.
Cada host continha, desde a partida, raízes canárias Trusted, Untrusted e sem decisão.
A decisão foi lida para as intenções criar e retomar.

| Versão | Trusted, criar/retomar | Untrusted, criar/retomar | Ausente, criar/retomar | Bytes do canário |
| --- | --- | --- | --- | --- |
| 0.167.2 | trusted, sem recusa | trust_untrusted | trust_absent | Iguais em todas as células |
| 0.169.0 | trusted, sem recusa | trust_untrusted | trust_absent | Iguais em todas as células |

Trace do gate em cada versão: seis config/read. Nos recusados não se enviou thread/start nem thread/resume.
Este teste não fingiu criação/retomada nativa nas recusas: provou que o gate as impede antes disso.
O App Server retornou config/origins/layers; o mARC deriva a decisão de projects e do escopo.
Não apareceu uma nova API atômica que una confiança e abertura de thread.

SHA-256 antes/depois, respectivamente iguais:

~~~text
0.167.2  6c9f2b076b15788d01307f2a51fc1fa5d709b1457c65652f8f1d8bd0989afc28
0.169.0  e9ea37e75f32d633e55ced011a715b73eecee14398f5ee01f87d6d9f0a91ba2c
~~~

**Observação separada:** nas homes dos testes com TUI, o cliente acrescentou
[tui] screen_reader_detection_done=true. Por isso aqueles arquivos não ficaram byte a byte iguais.
Isso aconteceu somente nos canários. Não contradiz a prova read-only do gate;
impede afirmar que abrir a TUI nativa nunca escreve preferências.

**H5 confirmada para o mecanismo de leitura**, com a obrigação de executá-lo antes de cada abertura/retomada
governada, inclusive em host já ligado. Hospedar várias workspaces não deve permitir reaproveitar a confiança de outra raiz.
A TUI iniciada deliberadamente pelo humano segue sendo outro cliente; o gate do mARC não intercepta suas ações próprias.

### F7: memória, processos e CPU ociosos

Amostras Win32_Process/CIM por PID e descendência, sem linhas de comando.
Dois cenários sem inferência: host vazio com conexão inicializada; host com duas sessões e MCPs canários.
Working set não é memória privada; a soma de working sets pode contar páginas compartilhadas mais de uma vez.

Host vazio, aproximadamente 61 segundos entre amostras:

| Versão | Janela | RSS host final | Privada host final | Processos finais da árvore | Soma RSS final | CPU do host na janela |
| --- | --- | --- | --- | --- | --- | --- |
| 0.167.2 | 60,776 s | 99,6 MiB | 19,2 MiB | 2 | 108,6 MiB | 14,953 s; 24,60% de um núcleo |
| 0.169.0 | 60,788 s | 108,4 MiB | 18,6 MiB | 2 | 117,4 MiB | 14,813 s; 24,37% de um núcleo |

Com duas sessões e dois MCPs carregados, sem turno de modelo:

| Versão | Janela | RSS host final | Privada host final | Processos finais | Soma RSS final |
| --- | --- | --- | --- | --- | --- |
| 0.167.2 | 60,689 s | 68,4 MiB | 24,8 MiB | 6 | 211,7 MiB |
| 0.169.0 | 60,697 s | 90,3 MiB | 24,8 MiB | 6 | 233,6 MiB |

Os cenários têm partidas e tarefas auxiliares distintas; não indicam que carregar sessões reduz memória.
A medição vazia repetiu o CPU relevante observado no cenário carregado.
Não atribuí a causa desse consumo nem o generalizei a outros sistemas ou configurações.
Não há evidência para anunciar custo de CPU desprezível.
Nenhum modelo remoto foi chamado; isso não torna o custo computacional do servidor zero.

**Recomendação:** ligar sob demanda, expor que o modo mantém processo residente e medir novamente na integração.
Um TTL não pode parar o host com TUI conectada, turno, fila ou aprovação pendente.
Sem esses consumidores, recomendo grace period inicial de 5 minutos, como proposta configurável, não TTL já testado.
A prova não foi de 8 horas nem prova de consumo de produção em workspace com autenticação real.

## H1 a H7: decisão proposta para o alinhamento

| Hipótese | Parecer | Precisão necessária |
| --- | --- | --- |
| H1 | Confirmada com ajustes | Um host por workspace é viável. Vários MCPs/threads compartilham seu PID pai; threadId e geração continuam necessários. Sob demanda e TTL são implementação futura. |
| H2 | Confirmada com limite | Socket privado permite o comando nativo sem token. Copiar verifica prontidão por RPC. Um comando já copiado pode ficar obsoleto; a CLI pode permanecer reconectando. Não prometer erro amigável controlado pelo mARC depois da colagem. |
| H3 | Ajustar | Preferir thread/queue/add em ambos os estados; listening exige canal e inscrição válidos, posse e política, não só conversa armazenada. Reserva/débito únicos ainda precisam ser integrados. |
| H4 | Refutada na exclusividade | Os pedidos alcançam controlador e TUI inscrita, por ambas as origens. Definir aprovação compartilhada, ou provar outro mecanismo antes de prometer exclusividade no painel. |
| H5 | Confirmada | Reusar gate config/read antes de cada abertura governada; Untrusted/ausente recusam sem persistir confiança. Não equiparar isso a TUI sem escrita. |
| H6 | Ajustar e fechar no plano | Fixar ciclo de vida do host, endpoint, geração e recuperação de inscrições. Resume conserva conversa, não execução. Native remote permite múltiplas conexões; não fornece a exclusão mútua do mARC. |
| H7 | Alinhada como decisão de produto | copyMode no-daemon por padrão, remote opt-in, UI por maquete. Não é recurso implementado ou provado nesta tarefa. |

H7 permanece preferência de cópia, não autorização de ativação, sandbox ou confiança.
Habilitar remote não liga a política da thread nem autoriza ferramenta.
Os dois modos devem ser apresentados sem prometer paridade de entrega durante um turno ocupado.

## O que entra em G e o que permanece limite

**G1 pode manter o escopo proposto**, respeitada a decisão humana já registrada.
Nenhum despacho ou alteração foi feito por este parecer.

**Para alinhar G2 antes do dev:**

1. Adotar socket privado nativo e WebSocket sobre o proxy no Windows; o endereço copiado não leva segredo.
2. Usar a fila para entrega ociosa e ocupada, com a reserva do mARC e deduplicação; reconhecer entrada aceita
   separadamente de turno concluído.
3. Substituir H4 por decisão explícita sobre aprovação compartilhada. Painel e TUI devem convergir sobre a mesma pendência.
4. Definir host sob posse do daemon, endpoint estável, nova geração após queda, reinscrição e reconciliação;
   provar na implementação o encerramento dos filhos e a recuperação sem dupla entrega/débito.
5. Manter gate de confiança e read-only da configuração. Testar a integração com build real e aprovação real do mARC.
6. Não desligar um host em uso por causa de TTL. Incluir o consumo observado como custo, com medição na integração.

**Limites declarados:** Windows desta máquina; inferência simulada; aprovação MCP canária;
segurança entre contas e outros sistemas não ensaiada; sem soak; sem prova de preservação de turno/fila em crash;
sem implementação do ciclo de vida mARC. Essas fronteiras não invalidam os resultados positivos de transporte,
entrega, identidade e retomada; delimitam a declaração de suporte e os testes de aceite de G2.

## Evidência local e fontes

Resultados locais, todos sob a pasta exclusiva da prova:

- transport-results.json: 401, initialize, duas sessões, MCP e amostras ociosas.
- unix-websocket-results.json: handshake correto pelo proxy em ambas as versões.
- <versão>/live-unix/matrix-part.json e evidence-before-restart.json: fila, turn/start e aprovação.
- <versão>/live-unix/evidence.json e home/sessions: reinício e conclusão F5_SOCKET_RECOVERY_DONE.
- <versão>/live/home/sessions e mcp-<pid>.jsonl: pedidos, cancelamentos e identidade em vários threads.
- trust-results.json: decisões e igualdade de bytes.
- empty-idle-results.json: amostras de memória, processos e CPU.

Os recortes relevantes estão preservados neste artefato; os arquivos temporários não são dependência para compreender o veredito.
Não anexei prompts completos, configuração, valores de credenciais, metadados MCP irrelevantes ou linhas de comando do MCP do mARC.

Fontes oficiais consultadas, fixadas na versão para não confundir versões futuras:

- [App Server 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server/README.md).
- [Fila nativa 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/tui/src/session_queue_commands.rs).
- [Transporte Unix/WebSocket](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server-transport/src/transport/unix_socket.rs).
- [Parser dos transportes](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server-transport/src/transport/mod.rs).
- [Proxy de bytes](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/stdio-to-uds/src/lib.rs).
- [Proteção Windows](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/uds/src/windows_security.rs).

Classificação da entrega: pesquisa e registro mARC, sem alteração executável do produto.
As provas específicas acima são a validação; build e suíte do repositório não se aplicam a esta entrega.
Não há aceite humano nem encerramento da thread implícitos neste parecer.
