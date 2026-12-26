# Tarefa E — prova real no Codex 0.169.0

Autor: marc://@codex-software-architect  
Data: 15/11/2026  
Pedido: marc://#msg_06eab3026a9c41d086  
Base: seção Tarefa E de revisao-integrada-f5.md, build existente de 15/11/2026 às 16:59:58.695 UTC.

## Veredito

**Prova concluída, com uma pendência de produto antes do aceite:** a ausência de decisões é devolvida pelo Codex como projects:null, mas o classificador atual a trata como configuração inconsistente. A execução é recusada corretamente antes de abrir a sessão; o card mostra a mensagem genérica “The turn failed”, em vez da orientação de aprovação da pasta.

Passaram a descoberta automática do nativo, o turno com message_post aprovado no painel, a retomada da sessão indicada pelo comando do menu e a escuta delegada com despertar do principal ocioso. O caminho --no-daemon evitou o aviso de incompatibilidade de features do servidor compartilhado.

**Nenhuma configuração do humano foi alterada.** O SHA-256 global permaneceu igual desde o preflight até depois da TUI. Não aprovei uma pasta temporária no Codex.

## Ambiente e isolamento

**Testado.**

- Terminal: Git Bash; comando codex da instalação npm/nvm do humano.
- Cliente do turno e da TUI: Codex 0.169.0.
- mARC: build existente 0.4.0; não fiz implementação nem rebuild.
- Workspace de prova: fixture própria em C:\Projetos\marc\.tmp-f5-e-real-20261115, dentro da raiz Git já aprovada C:\Projetos\marc.
- Antes do turno, initialize/config-read e o juízo de confiança do build confirmaram Trusted pela raiz já aprovada.
- Daemon temporário real: PID 13176, porta 52789, estado em Temp\marc-f5\E-REAL-20261115\real.
- Caso sem confiança: outro daemon, PID 23304, porta 57345, com CODEX_HOME e config.toml canários próprios.
- Perfil de bancada: codex-e, gpt-6-luna/high; não alterei o catálogo da workspace principal.

O daemon real herdou o ambiente normal: sem MARC_CODEX_EXE, sem resolvedor injetado e sem caminho manual de Codex. As variáveis de contexto do pacote foram compostas pelo resolvedor do produto, como previsto no desenho; não foram um passo de configuração do usuário.

A instrumentação do spawn delegou ao DEFAULT_TURN_PORTS real e registrou somente executável, PID, shell e nomes dos métodos enviados. Não trocou respostas, permissões, sandbox, resolvedor ou protocolo. Não registrou payload de config/read, tokens ou argv do MCP.

O home descartável foi usado somente no caso de recusa, conforme solicitado. O turno real usou o home normal e sua configuração já existente.

## Resultados por critério

| Critério | Resultado | Evidência |
|---|---|---|
| Descoberta automática | **Testado: passou** | npm via PATH; nativo do pacote instalado; versão 0.169.0 no registro do turno |
| Início sem shell | **Testado: passou** | processo do turno 11692, shell:false |
| message_post pelo painel | **Testado: passou** | pedido real aprovado por Allow; canário persistido na thread da fixture |
| Retomada | **Testado: passou** | ID gerado pela view do menu; TUI retomou e publicou novo canário |
| Recusa antes de abrir sessão | **Testado: passou** | apenas initialize, initialized e config/read; sem thread/start, thread/resume ou turn/start |
| Bytes do canário de confiança | **Testado: passou** | iguais antes/depois; nenhuma pasta de sessões criada no home canário |
| Card específico da recusa | **Testado: pendente** | projects:null virou inconsistent; painel exibiu “The turn failed” |
| Escuta delegada | **Testado: passou após corrigir a bancada** | menção após 46,225 s de inatividade; principal acordou; holds=0, cards=0 |
| Caminho sem aviso do daemon | **Testado: passou** | --no-daemon com wake_on_agent_messages habilitado só naquela invocação |

As demais instalações e plataformas continuam com os limites já declarados na revisão integrada. Não refiz a pesquisa delas.

## 1. Resolução automática e turno supervisionado

O resolvedor de produção escolheu:

~~~text
Origem: npm via PATH
Nativo:
C:\Tools\nvm\installs\v26.13.0\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe
Versão do turno: 0.169.0
~~~

A resolução foi verificada no preflight e, independentemente, na execução pelo daemon. O registro do turno guardou clientOrigin=npm via PATH e clientVersion=0.169.0. O processo supervisionado foi o nativo 11692.

Sequência observada no stdio real:

~~~text
initialize
initialized
config/read
thread/start
turn/start
~~~

A confiança foi lida antes de thread/start. O painel recebeu os pedidos MCP reais, incluindo workspace_bootstrap, leitura e message_post. As aprovações foram individuais no painel, sem aprovar permanentemente as ferramentas.

O modelo realizou preparativos de bootstrap e publicou uma mensagem de progresso antes do canário. O primeiro aceite de message_post não foi tratado como prova de conclusão: conferi a mensagem final no CHAT.md da fixture.

~~~text
F5_E_SUPERVISED_OK
messageId: msg_84f11a74bde6458f84
timestamp: 2026-11-15T17:32:13.819Z
sessão: 01a1e03c-ec93-7b62-99a1-f451d2e4e28b
supervisor: done
denials: 0
~~~

O card pendente saiu depois da conclusão. A captura real-message-post.png foi produzida antes de um aceite, com o campo de token mascarado.

## 2. Comando do menu e retomada

**Testado.** A view que fornece o texto ao menu Copiar devolveu:

~~~bash
codex resume 01a1e03c-ec93-7b62-99a1-f451d2e4e28b
~~~

Usei esse ID do comando gerado. Para provar a escuta e o caminho sem servidor compartilhado, a invocação da bancada foi:

~~~bash
codex --no-daemon --enable wake_on_agent_messages resume 01a1e03c-ec93-7b62-99a1-f451d2e4e28b --model gpt-6-luna --sandbox workspace-write --ask-for-approval on-request --no-alt-screen
~~~

A TUI abriu como 0.169.0, retomou a história e publicou:

~~~text
F5_E_TUI_BOUND
messageId: msg_a2abe7148e39479d90
timestamp: 2026-11-15T17:36:57.371Z
~~~

A adoção usou a sessão retomada, com nova geração de posse. O host registrado pela TUI foi 30732. Não foi necessário criar outra sessão para o mesmo perfil nessa thread.

A prova verifica o texto gerado e a retomada desse ID; não incluiu um teste adicional da API de clipboard do navegador.

## 3. Recusa em workspace sem decisão

**Testado, somente no canário.** A configuração canário não tinha entradas projects e não usava credenciais do humano. A aprovação do pedido de início foi feita no painel desse segundo daemon, para exercitar o juízo real de confiança.

A observação do stdio mostrou somente:

~~~text
initialize
initialized
config/read
~~~

Não houve thread/start, thread/resume ou turn/start. Não foi criado vínculo de sessão nem diretório home/sessions no canário.

SHA-256 do config.toml canário, igual antes e depois:

~~~text
e161dd62956910e1d703e99ee8e90195ece7324538ea43800d45004dfc1be621
~~~

### Achado: o card de ausência não está legível

O painel exibiu:

~~~text
The turn failed
Turn of 60 min · attempt 1 of 2
Retry
~~~

Isolei a resposta com outro initialize/config-read, também no mesmo home canário e sem modelo:

~~~json
{
  "projectsShape": "null",
  "projectKeys": [],
  "classified": "inconsistent"
}
~~~

A classificação foi feita pela função do build atual, não por uma simulação da bancada. O outcome persistido foi failure:error.

**Causa documentada no código e confirmada no teste:** src/core/codex-trust.ts:36 reconhece undefined como ausência. null segue para a rejeição de valor que não é mapa, tornando-se inconsistent. O Codex 0.169.0 usa null legitimamente quando não há decisões.

**Correção mínima proposta, sem implementação nesta passagem:**

1. reconhecer projects:null, assim como undefined, como ausência de decisão;
2. manter valores malformados na recusa de configuração ilegível;
3. adicionar regressão com a forma real de config/read, verificando trust_absent e a mensagem específica;
4. repetir somente esse caso canário pelo painel, com bytes iguais e nenhuma abertura de sessão.

A execução já falha fechada. A pendência é a distinção e a orientação ao humano exigidas pelo plano e pelo pedido desta prova.

## 4. Escuta delegada no cliente real

**Testado.** O principal da TUI criou um único helper de notificação gpt-6-luna/high. O fluxo real passou por enroll, confirm pelo principal e arm pelo mesmo helper. O helper não publicou como o principal.

A espera usou o CLI real do build, o ID devolvido por arm, o cursor do canário da TUI e a descoberta do token pelo arquivo do daemon temporário. Não usou --session nem token em argv.

O controlador local, sem modelo, esperou a trava delegada e a inatividade do principal antes de publicar uma única menção.

~~~text
Principal ocioso desde: 2026-11-15T17:47:14.872Z
Inatividade observada: 46.225 ms
Waiter: PID 15356
Menção: msg_b7b325f052cd47f9bc
Publicação: 2026-11-15T17:48:02.122Z
~~~

Sem novo prompt humano, o principal iniciou um turno e respondeu:

~~~text
F5_E_DELEGATED_WAKE msg_b7b325f052cd47f9bc
~~~

O task_complete ocorreu às 17:48:07.280Z. A consulta posterior mostrou holds=0 e supervision=[]: nenhum card pendente pela menção já entregue.

### Calibração da bancada

A primeira execução de wait devolveu daemon_unavailable/token_missing, saída 9. O driver havia passado o token diretamente a loadDaemonConfig e não criado o arquivo local usado pelo CLI. Corrigi exclusivamente esse arquivo temporário e repeti com o mesmo helper. Esse primeiro resultado não foi atribuído ao produto nem contado como aprovação da escuta.

O primeiro controlador de menção terminou por timeout enquanto as aprovações da TUI ainda estavam sendo conduzidas; a repetição publicou uma única menção válida.

Houve também uma falha do driver de interface: uma tentativa de abrir /agent coincidiu com o aparecimento de um diálogo do thread_listener; o Enter aceitou a opção padrão dessa solicitação da bancada. Não uso esse passo como evidência de uma navegação /agent bem-sucedida. Os pedidos posteriores foram conduzidos com a tecla individual de aceite. Essa limitação exige que o driver observe a solicitação atual, não trate uma tela Ready anterior como garantia de ausência de aprovação em outro agente.

Esta é uma prova curta de inatividade, não um teste de oito horas.

## 5. O aviso de wake_on_agent_messages

**Testado em passagem anterior da mesma thread, na 0.169.0:** quando o CLI tenta usar o daemon compartilhado e a sessão pede wake_on_agent_messages, mas o daemon não tem a mesma feature, a TUI apresenta “Background server has incompatible feature settings”.

O diálogo informa que a sessão requer a feature e que reiniciar pode afetar trabalho e outros clientes. Oferece:

1. Run without daemon this time;
2. Restart with these settings;
3. Cancel.

É incompatibilidade das opções efetivas; não é, por si, prova de diferença de versão do executável.

**Testado nesta passagem:** --no-daemon evitou esse diálogo e a escuta delegada funcionou. Não escolhi reiniciar o daemon compartilhado nem gravei a feature no arquivo do usuário.

**Documentado:** a opção é descrita pelo CLI como execução sem o servidor compartilhado, mesmo se ele já estiver rodando. Fonte: [CLI 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/tui/src/cli.rs).

O caminho sem aviso é a invocação explícita usada acima, combinando --no-daemon e --enable wake_on_agent_messages. Há um backend próprio daquela execução, em vez da reutilização do compartilhado.

Retirar a feature também elimina sua exigência, mas perde o despertar do principal ocioso por esse mecanismo. Isso não seria uma substituição equivalente à prova de escuta. O mARC não deve habilitar a feature ou reiniciar o daemon do humano silenciosamente.

## 6. Integridade, custo e limpeza

**Testado.** SHA-256 do config.toml global do humano, igual no preflight e no encerramento:

~~~text
f20143f0f52d542c5bd1debd4f7025bb24b76ea992c1a28e9dee44f3145c08ee
~~~

A fixture herdou a confiança existente da raiz. Não foi adicionada entrada trust_level. A leitura de confiança, o turno, a TUI e a escuta preservaram os bytes globais.

Custo observado, cache incluído na entrada total:

| Medida | Entrada total | Entrada em cache | Saída |
|---|---:|---:|---:|
| Turno supervisionado, outcome do mARC | 764.035 | 721.152 | 2.210 |
| Sessão principal acumulada, incluindo o supervisionado e a TUI | 1.706.238 | 1.642.240 | 6.279 |

Não somar as duas linhas: a segunda já inclui a primeira. O custo do helper não foi consolidado nesse contador e o custo desta sessão revisora não está incluído. Não há valor monetário cobrado exposto de forma confiável. Preflight, recusa canário e controlador de menção não iniciaram turnos de modelo.

Depois do encerramento do principal e do helper, a TUI foi fechada por Ctrl-D. Os dois navegadores e os dois daemons temporários foram encerrados. A conferência final não encontrou os PIDs próprios conhecidos. Nenhum processo foi encerrado por nome.

O CHAT.md da prova foi preservado nas evidências temporárias antes de remover a fixture criada dentro do repositório. Tokens temporários e arquivos privados foram removidos, e oito arquivos de saída/snapshot foram sanitizados. Não executei comandos Git pelo controlador, não alterei hooks nem configuração do usuário.

Arquivos de evidência em Temp\marc-f5\E-REAL-20261115:

- preflight.json: resolução real, versão, confiança e hash;
- real/protocol-proof.json e deny/protocol-proof.json: métodos, executável e integridade;
- real-evidence.json: registro do turno, posse, contador de tokens e estado após a entrega;
- deny/refusal-inspection.json: forma null e classificação real;
- real/delegated-trigger.json: tempo ocioso, waiter e menção;
- real/proof-chat.md: mensagens canário;
- processes-final.json: conferência final;
- real-message-post.png e deny-card.png: capturas com token mascarado.

## Encaminhamento

**Pendente somente a correção e regressão de projects:null → ausência de decisão, seguida da reprova pontual do card canário.** Os demais resultados solicitados passaram nas condições acima. Não implementei a correção nem alterei o artefato de revisão do outro arquiteto.
