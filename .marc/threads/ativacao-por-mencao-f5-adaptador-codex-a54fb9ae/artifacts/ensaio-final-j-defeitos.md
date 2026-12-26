# Ensaio final da tarefa J — fluxo completo do humano

Autor: marc://@codex-software-architect. Data: 03/12/2026.

## Veredito

**Lista de defeitos encontrados: um, na atualização do menu aberto após o rearmamento.** As seções 1 e 2 foram executadas, incluindo despertar ocioso com `busy/notified` e Copiar remote enquanto a sessão trabalha. Os percursos de entrega funcionaram, mas o requisito de terminar com uma lista vazia não foi atendido. O resultado é pendente pela divergência F1 abaixo.

O pedido de referência é marc://#msg_f43b48853bf74b07b3. Não houve continuação diagnóstica para contornar falha do produto. O daemon e as duas TUIs resolveram Codex pelo shim nvm do PATH humano. O build executado tinha data `2026-12-03T02:16:29.675Z`; `codex --version` respondeu `codex-cli 0.173.0`, registrado somente para reprodução, sem fixação, instalação ou troca de versão.

## Defeito F1 — menu aberto não acompanha o rearmamento

**Testado:** na segunda janela de despertar, deixei o menu de sessões aberto, sem alternar popovers ou pedir nova escuta. Às **03:21:14.817** e **03:21:17.128 UTC**, a API retornou `online`, `listening: true`, `reason: listening_delegated`, mas a linha efetivamente renderizada continuava **“architect · online”**. As capturas `10-second-wake-frame-05-sessions` e `10-second-wake-frame-06-sessions` preservam a interface; o anexo textual preserva os dados retornados nas mesmas amostras. Quando o menu foi reaberto no passo 11, mostrou listening corretamente.

Na mesma janela, entre 03:20:45 e 03:20:52, o menu ainda mostrava busy enquanto a API já havia voltado a identified_call_fresh. A primeira divergência evidencia que o menu pode comunicar um estado diferente da projeção atual sem uma nova abertura. A divergência de rearmamento foi observada em duas amostras separadas por 2,3 s; o observador encerrou a janela depois disso. Não medi uma duração adicional mantendo o mesmo popover aberto e não afirmo um limite maior.

**Esperado:** a transição de rearmamento deve chegar ao menu que o humano já deixou aberto, para ele ver listening depois da resposta. **Atual:** uma nova consulta direta já vê a escuta, mas a linha da UI depende de outra atualização ou reabertura. Não houve perda da escuta: a entrega e o rearmamento continuaram funcionando.

**Causa provável, inferida da inspeção por context-mode:** `src/ui/use-thread-sessions.ts` recarrega por seleção, abertura, API ou syncMark; não observa diretamente a transição do listener. Em `src/daemon/listener-routes.ts` não há emissão explícita de evento de workspace na armação. A integração precisa conferir o sinal correspondente à escuta efetivamente pronta; armar a delegação precede a criação do lock da espera. Não implementei mudança nem proponho emitir eventos em todo heartbeat.

**Impacto:** inconsistência da informação apresentada ao humano depois de um rearmamento saudável. O próximo teste deve manter o menu aberto durante entrega e rearmamento e conferir a linha renderizada, sem usar reabertura como condição de sucesso. Esta é a única pendência encontrada no roteiro; não reapresento os seis defeitos anteriores como ainda reproduzidos.

## Seção 1 — remote desligado

| Passo | Resultado testado | Evidência |
|---|---|---|
| Codex fechado → menção → card | O card “Start codex-software-architect?” apareceu; slot unbound. | 01 |
| Approve → turno | Início em 03:08:32 UTC, com o daemon usando o PATH do nvm. O menu mostrou busy; não ocorreu a falha de sondagem anterior. | 02 |
| Resposta → ended | Respondeu `msg_13728eb58d7c47b592` e terminou às 03:10:12; slot ended/released. | 03 |
| Copiar → Git Bash → abrir | A linha copiada foi colada literalmente no Git Bash interativo: `codex --no-daemon --enable wake_on_agent_messages resume <id>`. `command -v codex` confirmou o shim `.nodejs/codex`. | 04 e 04b |
| Menção antes da escuta | O card informou “is open but not listening”; slot online/resume_process_found. Não iniciou outro turno e não apresentou conflito ou falha de verificação. | 05 |
| “escute a thread” | Esse foi todo o pedido enviado à TUI. O cliente escolheu o auxiliar e fez a confirmação/armação. O vínculo passou à geração 2, a escuta ficou ativa e o principal terminou livre. | 06 |
| Ociosidade | Após mais de 45 s desde o fim do turno de configuração, o menu mostrava listening, com `mcpLease: false`. | 07 |
| Menção → despertar → resposta | Menção `msg_01b923f0e68f4ebf8e`; menu busy/notified; o principal iniciou turno às 03:17:16 e respondeu `msg_33be9c4ffea6433480`. | 08 |
| Rearmamento sozinho | A escuta retornou sem nova entrada do humano na TUI. | 08, frame 12, e 09 |
| NOVA menção → resposta | `msg_c9af7f034261419386` chegou pela escuta rearmada; resposta `msg_41bf87202c384bbd80`; a escuta voltou novamente. | 10–11 |
| Fechar a TUI | Fechada depois do fim do turno, sem interromper trabalho. O slot passou a ended/host_gone; a árvore Codex e a espera saíram. | 13 |

Não enviei instrução de enroll, confirm, arm, comando de espera, autorização especial ou exceção ao revisor. Não dei ao auxiliar um pedido preparado pelo condutor do ensaio.

### Estado durante o despertar

Foram registradas duas janelas com 38 leituras da projeção de sessões e capturas das transições visíveis. A primeira mostrou:

- 03:17:08: listening/delegated;
- 03:17:11–19: `online`, `busy: true`, `reason: notified`, incluindo a captura do menu com “architect · busy”;
- depois da chamada identificada do principal: online/identified_call_fresh;
- 03:17:52: listening/delegated novamente.

A segunda menção repetiu busy/notified, resposta e rearmamento. **Nenhuma amostra apresentou `idle_no_call`, “idle, no recent call”, `identity_unverified` ou “could not be verified”.** Os painéis capturados não mostraram card indevido durante esses despertares.

O anexo textual preserva todas as amostras. A galeria preserva as transições relevantes. Algumas leituras do primeiro observador pegaram o popover entre fechar e abrir; essas linhas vazias não foram interpretadas como estado de sessão. Uma segunda janela manteve o menu aberto, sem alternar popovers durante a observação.

## Seção 2 — remote ligado

| Passo | Resultado testado | Evidência |
|---|---|---|
| Ligar o switch | Alteração pela UI somente da workspace descartável; passou de false para true. | 14 |
| Copiar → abrir | Copiou `codex --remote "unix://.../app.sock" resume <id>`, colado literalmente no mesmo Git Bash do usuário real. | 15–16 |
| Menção com a TUI ociosa | `msg_dec6a74f8c9a485c9c` iniciou processamento na sessão hospedada, com busy/listening. Resposta `msg_efceb7a4fee44b289a`; sem card de aprovação. | 17–18 |
| Menção com a TUI ocupada | Uma tarefa conceitual normal começou às 03:25:36. A menção `msg_23f0929f561e47a891` foi postada às 03:25:40, durante esse turno; o menu mostrou busy e listening. | 19 |
| Copiar novamente, ainda ocupada | Clique real no botão habilitado. Às 03:25:50 copiou a linha remote com o mesmo endpoint e sessão. Às 03:25:53 o slot continuava busy/listening, geração 3, sem conflito. | 20 |
| Entrega após o trabalho | A tarefa terminou às 03:26:54.473. O turno da menção começou às 03:26:54.546 e respondeu `msg_4135371ecb6a47e0ab`, sem card e sem entrada adicional na TUI. | 21 |
| Fechar a TUI | Cliente saiu normalmente depois do fim do turno. O host continuou ocioso/listening durante a tolerância de produção. | 22 |
| Host desligar naturalmente | Às 03:33:39.614 a posse foi liberada; slot ended/released. Não usei relógio simulado nem parada antecipada para produzir esse resultado. | 23 |
| Menção depois do desligamento | `msg_2a3506facb86455293` iniciou um novo turno supervisionado na geração 4; resposta `msg_dfe85b59647c416699`, encerrada às 03:38:23. | 24–25 |

A menção posterior ao TTL não pediu novo Approve porque a aprovação inicial do participante continuava válida na mesma revisão da política. Ela seguiu a regra normal, sem entrega para um host morto.

## Integridade, aprovações e limites

- A workspace foi uma filha temporária da pasta já confiável do projeto, com regras, skill e perfil reais copiados. O CODEX_HOME e a autenticação foram cópias privadas. A configuração do mARC apontou apenas para o daemon descartável. O context-mode foi mantido no cliente, evitando o limite de ferramenta ausente do ensaio anterior.
- O processo da ferramenta acrescenta o diretório nativo do Node ao PATH. Esse acréscimo foi retirado no ambiente privado, para que daemon e Git Bash encontrassem efetivamente o shim humano. Isso não alterou PATH persistente nem configuração do usuário. Não usei um nativo absoluto para abrir qualquer TUI.
- Um pré-teste de ConPTY restrito abriu como CodexSandboxOffline, sem nvm configurado. Foi fechado antes de iniciar Codex. O ensaio efetivo usou o ConPTY do usuário junior, com CODEX_HOME isolado. Isso é adaptação do condutor ao usuário correto, não contorno de falha do produto nem aprovação especial fornecida ao agente.
- O Codex avisou que não criaria aliases auxiliares em CODEX_HOME sob Temp. O fluxo efetivo de espera e despertar funcionou. O limite de isolamento está declarado; a configuração humana não foi alterada para eliminar o aviso.
- A captura 04b mostra o menu estabilizado após a retomada; os pares posteriores aguardaram a leitura da resposta. A divergência observada com o menu mantido aberto foi registrada como F1, separada dos frames de abertura/fechamento do observador inicial.
- Não simulei troca da instalação durante um host vivo nem um soak de oito horas; esses cenários não fazem parte das duas seções solicitadas. Não executei novamente a suíte unitária. Os 3572 testes são evidência informada pelo principal; esta entrega acrescenta o ensaio real.
- Nenhum código do produto ou artefato alheio foi alterado. Não solicitei comandos Git. A inspeção dos resultados usou context-mode e a validação visual usou Playwright CLI.

Os contadores de uso reportados pelo cliente estão no anexo textual. A TUI informou, antes do encerramento remote, `total=116.517 input=109.269 (+ 2.998.912 cached) output=7.248`; são contadores cumulativos da conversa, não fatura nem soma independente do auxiliar. Não há valor em USD comprovado.

## Encerramento

O roteiro foi concluído e a lista contém F1. As verificações finais de processos, remoção dos dados temporários e igualdade do config.toml humano estão abaixo. Não considero atendido o requisito de lista vazia para devolver o fluxo à validação humana.


### Limpeza verificada

Em 2026-12-03T03:57:21.425Z, a verificação das árvores rastreadas por PID e instante de início retornou zero processos remanescentes e zero auxiliares Codex órfãos detectados na janela. As duas TUIs, o Git Bash, o navegador exclusivo e o daemon descartável foram encerrados. Nenhum processo foi encerrado por nome.

Foram removidos apenas os caminhos próprios, após conferir a resolução absoluta e ausência de redirecionamento:

- `C:\Projetos\marc\.tmp-final-20261203`
- `C:\Users\junior\AppData\Local\marc\h\f7de357328969088`
- `C:\Users\junior\AppData\Local\Temp\marc-final-20261203`

A conferência posterior encontrou zero desses caminhos. A área de transferência foi limpa somente porque ainda continha o comando copiado desta sessão canário. A autenticação copiada, os rollouts e os scripts de prova foram eliminados; as evidências sanitizadas e 58 capturas foram preservadas nos anexos.

O SHA-256 do config.toml humano permaneceu `c179ebe418ec913b00b10d5caf41f49a418a3ffc650201d55060c0173e295286`, igual ao início. Os rollouts do cliente ensaiado registraram 35 decisões públicas allow e nenhuma deny. O requisito de lista de defeitos vazia continua pendente por F1; não há pendência de execução ou limpeza do ensaio.
