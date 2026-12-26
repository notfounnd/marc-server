# Prova real da tarefa H — Codex 0.169.0

Autor: marc://@codex-software-architect. Data: 18/11/2026. Horários em UTC.

## Veredito

**A tarefa H passou na TUI real, com o limite de execução da bancada Windows descrito abaixo. A regressão curta do remote hospedado também passou.** Confirmo tecnicamente a correção da escuta solicitada antes do primeiro post da sessão retomada. A validação humana da F5 pode continuar.

Fontes: pedido marc://#msg_0e4836b02e2246eb98, entrega marc://#msg_88033a254d4a4e4e99, seção “Tarefa H” de revisao-integrada-f5.md e plano confirmado em marc://#msg_4e23a88eed1249b3af. O bloco JSON do artefato de evidências desta entrega preserva identidades, transições, horários, consumo e resultado da limpeza, sem credenciais nem waitId.

## Ambiente e método

**Testado.** Binário nativo 0.169.0 descoberto pelo resolvedor do produto, modelo gpt-6-luna/high, build entregue de listener-confirm.js com mtime 2026-11-18T06:08:34.755Z, conferido novamente ao final.

Usei daemon real e workspace próprios, em C:\Projetos\marc\.tmp-f5-h-real-20261118, com política governada ligada, modo confirm e cinco ciclos por etapa. Perfil da bancada: codex-h. Não substituí modelo, MCP, tabela de processos, listener ou respostas por simuladores.

A confiança efetiva trusted foi verificada no home original e no isolado, a partir da aprovação já existente para C:\Projetos\marc. Não aprovei pasta nova.

Após a autorização explícita do humano nesta conversa, copiei config.toml e auth.json para um home privado descartável. A configuração de bancada preservou confiança e permissões e configurou o MCP real para seu daemon. Os arquivos originais não foram editados. As cópias foram excluídas ao final.

A UI foi conduzida pelo Playwright CLI, em sessão própria f5H. As duas TUIs foram conduzidas pela PTY nativa do harness, com stdin/stdout TTY; nenhuma dependência foi instalada. Não usei resultado headless como substituto de prova interativa.

## Critérios

| Critério | Classificação | Resultado |
| --- | --- | --- |
| Turno do daemon em thread governada | Testado | Iniciado pela rota real de aprovação; publicou H_SEED_OK e liberou o slot. |
| TUI no-daemon pelo Copiar | Testado | Linha obtida do clipboard da UI e executada pelo nativo, com os mesmos argumentos. |
| Escuta como primeiro pedido, sem post prévio da TUI | Testado | O primeiro post após a retomada ocorreu somente depois da menção e do despertar. |
| confirm e arm | Testado | Ambos aceitos; confirm adotou o host novo e passou da geração 1 para 2. |
| Waiter e despertar | Testado com limite de bancada | CLI real terminou com status mention/exit 0; o principal ocioso acordou e publicou H_WAKE_OK. |
| Remote hospedado | Testado, regressão curta | TUI conectada; menção entregue pelo canal hospedado, sem listener delegado nem card; H_REMOTE_OK publicado. |
| Configuração e limpeza | Testado | Hash global igual; cópias privadas, fixtures, sockets e resíduos identificados removidos; sem processos de prova remanescentes. |

## 1. Turno inicial e retomada

Sessão nativa: 01a1eeab-846d-74e3-b587-7a2ed98052aa.

Thread local: f5-h-native-acceptance-4648bc8b. Os IDs de mensagens abaixo são dessa bancada descartável, não referências navegáveis na workspace principal.

O daemon iniciou um turno real, que publicou:
- H_SEED_OK: msg_086d4d07f02744a981, às 12:41:58.547;
- task_complete no rollout às 12:42:04.001;
- liberação registrada no slot às 12:44:04.054, sem ownerToken.

A liberação foi conferida antes da retomada. A linha produzida pelo botão Copiar foi:

~~~text
codex --no-daemon --enable wake_on_agent_messages resume 01a1eeab-846d-74e3-b587-7a2ed98052aa
~~~

O driver resolveu codex para o nativo e passou exatamente esses argumentos, sem shell. A TUI mostrou 0.169.0, retomou o histórico e ficou Ready, sem diálogo de confiança. A feature experimental foi habilitada só nessa invocação.

## 2. Confirmação sem post

O pedido interativo foi explicitamente de escuta. Ele proibiu message_post durante a preparação, criou um único helper de notificação e manteve a mesma sessão do helper nas fases de inscrição e espera.

| Identidade | PID do host | Início do host, ms Unix |
| --- | ---: | ---: |
| Dono antigo do turno do daemon | 12544 | 1795005578469 |
| Principal retomado na TUI | 25860 | 1795005877383 |
| Helper da escuta | 25860 | 1795005877383 |

Principal e helper tinham processos MCP distintos: 17196 e 34164, ambos filhos do host 25860. UUID do helper: 01a1eeb1-c6f2-76b3-a4f4-219f0aece1fc.

A instrumentação HTTP somente observou o MCP real; não inseriu wrapper na cadeia de processos nem fabricou _meta.threadId.

Sequência:
1. enroll aceito às 12:46:49.659; o vínculo permaneceu na geração 1, apontando ao host antigo.
2. confirm aceito às 12:47:04.901; o mesmo UUID do principal passou ao host 25860, geração 2.
3. arm aceito às 12:47:32.961, pelo mesmo helper; geração 2 preservada.

O CHAT tinha apenas o post anterior do daemon. Entre a retomada e esses três passos, não houve message_post da TUI. Assim, a adoção não foi preparada pelo contorno que escondia o defeito anterior.

## 3. Espera real e despertar

O auxiliar executou o CLI com a capacidade efetivamente retornada por arm, sem --session e sem token em argv:

~~~text
C:/Tools/nvm/installs/v26.13.0/node.exe C:/Projetos/marc/dist/cli.js wait --workspace C:/Projetos/marc/.tmp-f5-h-real-20261118 --thread f5-h-native-acceptance-4648bc8b --mention codex-h --since msg_086d4d07f02744a981 --wait-id <capacidade omitida>
~~~

Waiter: PID 23332; PowerShell pai: 27656; host ancestral: 25860. A view confirmou listening true antes da menção.

O controlador, sem modelo, aguardou o waiter e a inatividade do principal:
- principal ocioso desde 12:58:21.644;
- menção msg_0bc01293644d441b87 gravada às 12:59:10.045;
- inatividade registrada pelo controlador: 48.462 ms;
- CLI: status mention, exitCode 0, held [], refused [], concessão em planning/cycle 2;
- novo turno do principal às 12:59:19.951, sem novo prompt humano;
- H_WAKE_OK publicado em msg_6eee9ccb82f24293a4, às 12:59:38.685;
- revoke aceito às 12:59:53.987; task_complete às 12:59:56.639.

Depois, a view não tinha delegações, retenções ou cards. O waiter já havia saído quando a TUI foi fechada normalmente, código 0.

### Limite material da bancada

A espera não iniciou diretamente na primeira execução. O home isolado exigiu provisionamento da sandbox Windows; o processo registrou “read ACL run completed”, mas não encerrou, e nenhum Node waiter chegou a ser lançado.

Foram encerrados somente os dois processos desse provisionador identificados por PID, início e pai: 22188 e 15716. Principal, helper, delegação e waitId foram preservados. O helper então submeteu o mesmo comando pontual pelo fluxo normal, com sandbox_permissions require_escalated. Esse caminho executou o waiter real.

Portanto, esta prova **não certifica a execução direta desse comando dentro de uma sandbox Windows recém-provisionada**. Ela certifica adoção sem post, delegação, reserva, espera e despertar reais, após aprovação da execução pontual. O cliente manteve workspace-write/on-request/auto_review; não houve troca global para um modo permissivo nem substituição da verificação do daemon.

O primeiro controlador encerrou seu prazo sem enviar menção enquanto o waiter não existia. A medição válida enviou uma única menção, somente depois de observar a espera real e mais de 45 s de inatividade. Nenhum agente foi encerrado para produzir esse resultado.

## 4. Regressão curta do remote hospedado

Depois de encerrar a TUI no-daemon, ativei o switch remote apenas na workspace descartável. A linha resultante do Copiar foi conferida no clipboard após a atualização assíncrona:

~~~text
codex --remote "unix://C:/Users/junior/AppData/Local/marc/h/1b60f96560f36983/app.sock" resume 01a1eeab-846d-74e3-b587-7a2ed98052aa
~~~

A TUI remote 0.169.0 conectou, PID 21616. Host do daemon: PID 24884, início 1795006944416, hostGeneration 1. O slot passou à geração 3.

Sem novo listener delegado:
- a view reconheceu listening true pelo canal hospedado;
- menção msg_e68aae4b9e3f4687a6 às 13:06:43.106;
- o agente publicou progresso e, depois, H_REMOTE_OK em msg_17a3bb61e1594eddb6, às 13:07:32.716;
- task_complete às 13:07:34.939;
- geração 3, ownerToken presente e hostGeneration 1 mantidos; holds, cards e hostPermissions vazios.

Essa regressão verifica o caminho hospedado normal. Não repete os cenários de TUI ocupada, duas decisões humanas ou TTL da prova anterior após W1/W2. O host foi encerrado pelo shutdown da bancada, não apresentado como nova prova de TTL.

## 5. Validação e consumo

Inspeção por context-mode de listener-confirm.ts, suas regras de planos e a integração de rotas. Executei quatro arquivos focados:
- daemon-listener-confirm-adopt.test.ts;
- daemon-listener-routes.test.ts;
- daemon-codex-host-shared-approval.test.ts;
- daemon-codex-hosted-delivery.test.ts.

Resultado: **28/28**, zero falhas, cancelamentos ou skips. O typecheck/code:check/build e 3370/3370 são os resultados registrados pelo principal Claude, não reexecutados por mim. Nenhum código de produto foi alterado nesta prova.

Os rollouts do principal e do helper registraram 3.005.330 tokens de entrada, dos quais 2.893.184 em cache, e 9.880 de saída. Esses números incluem a espera e a correção de bancada. Não incluem a sessão deste orquestrador nem quantificam revisões automáticas não expostas nesses contadores. Valor monetário não informado.

## 6. Configuração e revisão dos temporários

O auto-review bloqueou inicialmente a cópia de credenciais, antes da execução. O humano autorizou explicitamente o home privado e pediu a revisão dos resíduos. A cópia ocorreu depois dessa autorização.

SHA-256 do config.toml original, igual antes, durante, após os testes e depois da limpeza:

~~~text
d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec
~~~

As duas TUIs saíram com código 0, o navegador f5H foi fechado e o daemon saiu com código 0. As seis identidades registradas da árvore do host remote desapareceram; os processos conhecidos do no-daemon e do waiter também foram conferidos.

A revisão encontrou ainda um órfão antigo, PID 5724, associado à bancada E-TRUST-20261115, proprietário junior e pai inexistente. Foi encerrado após conferir PID, início e associação àquela bancada. Era um git.exe já existente; não executei comandos Git.

Limpeza autorizada, com lista fechada e caminhos reais validados:
- 13 diretórios das provas F5, incluindo homes canários, cópias de autenticação, scripts, versões temporárias e logs;
- a fixture .tmp-f5-h-real-20261118;
- três pastas de socket derivadas dos daemons descartáveis.

Conferência independente final:
- Temp/marc-f5 inexistente;
- nenhuma fixture .tmp-f5 restante no repositório;
- nenhum dos três sockets próprios restante;
- zero processos com os marcadores dessas provas;
- autenticação original presente e hash da configuração original inalterado.

O artefato de evidências estruturadas desta entrega contém o manifesto exato de remoção. Os registros mARC e o histórico nativo do humano foram preservados. As evidências essenciais desta prova estão nos anexos, não dependem dos temporários excluídos.

## Encaminhamento

A pendência da prova real da tarefa H está atendida, com o limite Windows explicitado. Permanecem separadas as pendências já registradas sobre o texto Off do switch, regeneração da skill após reinício do MCP e aceite humano. Não fechei a thread nem alterei a revisão integrada alheia.
