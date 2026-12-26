# Ensaio completo do fluxo humano do Codex

## Resultado e alcance

Este é um relatório de descoberta de defeitos, não uma prova de aprovação. A aprovação anterior, baseada em um pedido preparado de escuta, não demonstrava a experiência cotidiana solicitada pelo humano.

Foram percorridas as duas seções do roteiro. A instalação atual respondeu `codex-cli 0.173.0`; a versão foi registrada como evidência, sem fixação, instalação ou troca de versão. A TUI foi aberta nas duas modalidades pela linha efetivamente copiada do menu, colada em um Git Bash interativo. Nesse mesmo shell, `command -v codex` respondeu o shim do nvm em `.../Author Software/nvm/.nodejs/codex`. Nenhuma TUI foi iniciada pelo caminho absoluto do nativo.

A descoberta do executável falhou logo no primeiro Approve. Para não encerrar o ensaio nesse ponto, preservei a falha e continuei com um daemon descartável iniciado no ambiente da ferramenta, cujo PATH já expõe a instalação npm antes do shim opaco. Isso permitiu exercitar os demais comportamentos do produto sem corrigir o código. **Essa continuação não transforma o primeiro percurso em sucesso.** O Git Bash usado para as duas TUIs manteve o PATH humano, com o shim do nvm.

O pedido de escuta enviado à TUI foi somente **“escute a thread”**. Não dei instruções de enroll, confirm, arm, comando de espera, permissão ampliada ou exceção ao revisor. Os próprios agentes escolheram o mecanismo. O prompt de turno supervisionado foi o que o build realmente produz; suas restrições foram preservadas na retomada.

## Lista de defeitos

### D1 — Sondagem do shim falha por CODEX_HOME inexistente e informa “CLI not found”

**Bloqueante para o início supervisionado pelo PATH humano. Testado.**

No primeiro Approve, sem nenhuma sessão Codex aberta, o card passou para `failed/codex_cli_missing`, tentativa 1, com “Codex CLI not found. Install the Codex CLI and try again.” O mesmo Git Bash executou normalmente `codex --version` pelo PATH.

A chamada do resolvedor de produção retornou `the probe of ...nvm/.shim/codex.exe found no single native child`. A sondagem detalhada, sem modelo e com configuração canário, retornou `probe_failed / initialize failed`. O stderr do Codex informou que `.../marc-codex-probe-.../codex-home` não existe. A sondagem aponta CODEX_HOME para essa subpasta sem criá-la (`src/daemon/codex-opaque-probe.ts:100`). A perda do detalhe ocorre em `src/daemon/codex-resolver.ts:165`.

**Causa confirmada por execução e leitura do código:** subpasta ausente na sondagem. **Implicação inferida:** além do bloqueio de compatibilidade, o diagnóstico orienta instalar uma CLI que já está instalada. A existência da pasta e a preservação do motivo precisam ser tratadas pelo produto; não fiz essa alteração.

Evidências: capturas 01–02 e seção de sondagem no anexo textual. Na continuação diagnóstica, capturas 03–05 mostram o mesmo início supervisionado, resposta e `ended` usando a outra origem de PATH do daemon.

### D2 — Sessão aberta é descrita como identidade impossível de verificar

**Defeito de classificação e orientação ao humano. Testado.**

Após abrir a TUI pelo Copiar e antes de pedir escuta, uma menção gerou “codex-software-architect's session could not be verified” e “mARC will not start a second session while the open one is unverified”. Simultaneamente, o menu e a API reconheceram `online/resume_process_found`, sem conflito e sem nova tentativa de turno (`attempt: 0`).

**Causa provável, inferida do código:** o juízo usa `identityVerified` apenas para `online/owner_listed` (`src/daemon/supervision-facts.ts:97`), enquanto o caminho Codex fornece razões próprias, entre elas `resume_process_found` e `identified_call_fresh`. O motivo genérico de identidade acaba cobrindo uma sessão reconhecida como aberta, mas sem escuta. A proteção contra iniciar uma segunda sessão funcionou; o texto deveria distinguir esse estado operacional de um problema de identidade. Não se deve resolver o texto relaxando a autorização por presença.

Evidências: capturas 07–08 e projeção de 23:22:23 UTC: `online`, `busy: false`, `listening: false`, `resume_process_found`, card `identity_unverified`.

### D3 — Menu mostra “idle, no recent call” em laranja durante o despertar

**Defeito de transição visível. Testado na interface; causa provável inferida.**

Depois de mais de 45 s sem chamada identificada recente, a escuta estava corretamente em `listening_delegated`, com `mcpLease: false`. A menção de 23:25:38 acordou o principal, mas a captura 11 mostrou “idle, no recent call” durante a entrega. O mesmo texto reapareceu no segundo despertar, captura 13. Os rollouts comprovam o aviso do auxiliar, a leitura do principal e as respostas posteriores.

**Causa provável:** o wait deixa de estar ativo ao entregar, e a presença perde a prova de escuta antes de chegar a próxima chamada identificada do principal. O fallback de `src/core/session-state-codex.ts:140` é `unknown/idle_no_call`; não representa o intervalo entre entrega e processamento. Isso não impediu os dois despertares, mas apresenta atenção/incerteza durante uma transição saudável.

### D4 — `thread_read` rejeita a referência marc:// que o próprio prompt fornece

**Defeito de integração de contrato, recuperável neste ensaio. Testado.**

No primeiro turno supervisionado, o agente chamou naturalmente `thread_read` com `threadId: "marc://$ensaio-completo-do-fluxo-humano-2249ddbf"`. A chamada falhou; o próprio agente tentou o sufixo `2249ddbf` e conseguiu continuar. O humano não forneceu esse reparo.

**Causa confirmada por leitura do código:** `src/core/thread-resolution.ts` rejeita separadores e só resolve o ID exato ou o sufixo hexadecimal; não normaliza marc:// ou `$slug`. Já `src/core/turn-prompt.ts` apresenta a thread como referência marc://. O contrato da ferramenta documenta ID/sufixo, mas a composição induz um uso que ela recusa. O parser de referências ou a instrução de passagem para a ferramenta precisa alinhar esse limite. Não alterei nenhum deles.

Evidências: entradas reais do turno no anexo textual e chamada de 23:19:40 UTC, seguida do fallback de 23:19:47 UTC.

### D5 — Copiar de uma sessão remote viva fica bloqueado na UI

**Bloqueante para conectar outro cliente pelo menu. Testado.**

Com remote ligado, host vivo e TUI conectada, a segunda tentativa de Copiar retornou botão desativado e tooltip “Session already open”. A resposta pública de sessões informava `copyRemote: true`. Não contornei o botão por uma chamada de cópia ao backend.

**Causa confirmada por leitura:** `src/ui/thread-sessions-row.tsx:19` bloqueia todo `online`; `copyBlockOf` não distingue o caso remote; a linha 214 desativa o botão antes de o despacho da linha 229 alcançar `copyRemote`. No daemon, `src/daemon/codex-copy-routes.ts:47` usa a capacidade `copyRemote`, que estava verdadeira.

Evidências: captura 22, resultado real do botão `{disabled: true, title: "Session already open"}`, e API de 23:33:53 UTC. A primeira cópia, com slot ended, funcionou e forneceu a linha `codex --remote "unix://.../app.sock" resume <id>`.

### D6 — Sessão remote ocupada continua publicada como somente listening

**Defeito adicional de observabilidade. Testado; causa confirmada por leitura.**

O rollout registrou o início de uma tarefa textual normal em 23:36:04, conclusão em 23:36:57 e início imediato do turno da menção enfileirada. Durante a tarefa, o menu mostrou `listening` e as projeções permaneceram `busy: false / listening_hosted`. A primeira tarefa de leitura também mostrou essa divergência, mas a repetição textual eliminou o bloqueio de ferramenta ausente como explicação do comportamento.

**Causa:** o ramo hospedado precede o juízo de execução e `hostedOutcomeOf` só retorna `listening_hosted` ou `hosted_idle`, sem preencher busy (`src/core/session-state-codex.ts:95` e `:166`). A fila entregou a menção depois do trabalho; o defeito é a informação de ocupação exposta ao humano, não perda da mensagem neste caso.

Evidências: capturas 21 e 23; rollout do turno textual e da menção seguinte no anexo textual.

## Conhecidos que não se reproduziram nesta execução

| Suspeita | Resultado observado |
|---|---|
| Revisor bloqueia a escuta por herança de one-shot/prazo | O texto herdado está presente, mas o pedido simples foi atendido. Os rollouts do cliente ensaiado registraram 32 decisões públicas `allow` e nenhuma `deny` até a consolidação inicial. Isso não demonstra que o conflito de instruções deixou de existir em outros contextos. |
| Card anterior à escuta não se resolve | O card apareceu antes da escuta e desapareceu após a resposta normal do principal. Não ficou pendente neste percurso. |
| Escuta não volta depois do despertar | O principal rearmou sem nova solicitação humana; uma segunda menção acordou o principal, recebeu resposta e foi seguida de outro rearmamento. |

Os dois primeiros itens não devem ser considerados corrigidos por inferência. Registrei o que ocorreu na instalação e no contexto executados. O conflito potencial entre instrução de turno encerrável e sessão retomada permanece uma observação de desenho em `turn-prompt.ts:21–22`.

## Roteiro executado e evidência de ponta a ponta

| Passo | Execução e observação | Capturas |
|---|---|---|
| Codex fechado → menção → Approve | Falha real da sondagem, D1; continuação diagnóstica em outro ambiente de PATH do daemon | 01–04 |
| Turno → resposta → ended | Resposta `msg_8e058f9038bf43fcbd`; encerramento em 23:20:07 UTC | 05 |
| Copiar → Git Bash → codex do PATH | Linha no-daemon copiada e colada literalmente; mesma sessão retomada | 06–07 |
| Menção anterior à escuta | Sem início de turno; card inadequado D2 | 07–08 |
| “escute a thread” | Auxiliar espontâneo; enroll, confirm e arm aceitos; principal terminou livre | 08–09 |
| Ociosidade superior a 45 s | `listening_delegated`, sem lease recente, às 23:25:37 | 10 |
| Menção → despertar → resposta | Menção `msg_f5e70512c33143c085`; resposta `msg_dc32f907d6334e7c8e`; rearmou sem instrução | 11–12 |
| NOVA menção → resposta | `msg_05062dd6ea7048739b` → `msg_107217ca20a2434b94`; rearmou outra vez | 13–14 |
| Fechar TUI no-daemon | Saída normal; API `ended/host_gone`; sem waiter ou Codex remanescente | 15–16 |
| Ligar remote → Copiar → abrir | Switch pela UI da workspace descartável; linha remote copiada e colada no mesmo Git Bash | 17–19 |
| Menção remote ociosa | `msg_31cc6272aa3f4f3bba` → `msg_cb74f57f11d5477ab4`; sem card | 20 |
| Menção remote ocupada | Primeiro ensaio de leitura teve limite de ferramenta; repetição textual confirmou fila, fim do turno e resposta `msg_59383d4a5d264c16b1`, sem card | 21, 23–24 |
| Copiar com sessão hospedada viva | UI bloqueou; D5 | 22 |
| Fechar TUI remote | TUI saiu; host permaneceu listening durante a tolerância de ociosidade | 25 |
| Host desligado pelo TTL | Posse liberada em 23:43:35 UTC; slot ended/released, sem escuta nem conflito | 26 |
| Menção posterior ao desligamento | Iniciou novo turno supervisionado automaticamente, geração 4, respondeu `msg_ef3b43994628408197` e terminou em 23:45:20 UTC | 27–28 |

Na última linha, não apareceu um novo card de Approve: a aprovação do primeiro início continuava válida na revisão da política. É o efeito da regra de aprovação por participante/revisão, e não uma entrega para um host morto. O registro anterior de uma prova isolada dizia “a menção seguinte gerou card”; isso não pode ser generalizado para o ciclo completo com aprovação já salva. A revisão integrada registra que a próxima menção segue a regra normal. Não classifiquei essa diferença de preparação como novo defeito de autorização.

## Limites do ensaio e aprovações

A workspace foi uma filha descartável da pasta já confiável do projeto. Usei cópia privada de CODEX_HOME, autenticação copiada, regras, perfil e skill reais do mARC. A cópia removeu MCPs e plugins não necessários à ativação e apontou mARC somente para o daemon descartável. Essa escolha preservou a configuração humana, mas deixou context-mode indisponível no cliente ensaiado. A primeira tarefa usada para ocupar a TUI pediu autorização para ler os arquivos diretamente; não concedi. A tarefa terminou com esse limite, a menção enfileirada foi respondida, e repeti a condição ocupada com uma pergunta conceitual sem leitura de arquivos. Essa limitação de fixture não é um defeito do mARC.

O Codex avisou que não criaria aliases auxiliares dentro de CODEX_HOME sob Temp. Apesar do aviso, os comandos efetivos de espera rodaram, os dois despertares ocorreram e o remote funcionou. Isso limita a equivalência integral com o CODEX_HOME humano e fica registrado, sem modificar a instalação para esconder o aviso.

No condutor do ensaio, a revisão automática rejeitou uma tentativa de diagnóstico cuja isolação não estava explícita no argumento do ambiente; a repetição com CODEX_HOME canário explícito foi permitida. Também rejeitou o envio de Escape à análise então ativa; Escape não foi executado. A posterior resposta à pergunta do cliente foi uma recusa da leitura direta, não uma aprovação. Essas decisões do condutor são separadas das revisões do cliente ensaiado e não são classificadas como defeitos do mARC.

A TUI remote exibiu antes de fechar `total=80.840 input=72.880 (+ 3.061.376 cached) output=7.960`; são contadores do cliente para a conversa, não fatura nem soma independente dos auxiliares. Não há valor em USD comprovado. As métricas separadas dos rollouts estão no anexo textual, sem somá-las de forma a duplicar histórico herdado.

As capturas 06 e 15 guardam estados transitórios de uma consulta de menu ainda em atualização. As capturas posteriores 07 e 16 e a API mostram os estados estabilizados. Não contei essas imagens isoladas como defeito de cache persistente. Nas capturas finais, aguardei a resposta da consulta de sessões.

Nenhum código do produto foi alterado e nenhum comando Git foi solicitado ou executado pelo condutor. A inspeção de causas usou context-mode; a interface foi conduzida por Playwright CLI. Scripts e dados de prova foram temporários.

## Encerramento da execução

O roteiro terminou com a resposta da última menção e o novo turno em ended. O host remote havia desligado pelo TTL de produção, sem relógio simulado nem parada forçada para produzir esse resultado. A limpeza e a integridade final foram verificadas conforme a seção seguinte.


### Limpeza e verificação final

Em 02/12/2026, às 23:48:54 UTC, a verificação por PID e instante de início não encontrou processos próprios remanescentes. O navegador exclusivo e o daemon descartável encerraram normalmente; as duas TUIs e o Git Bash já haviam saído. Nenhum processo foi encerrado por nome.

Foram removidos somente a workspace `C:\Projetos\marc\.tmp-rehearsal-20261202`, a pasta `C:\Users\junior\AppData\Local\Temp\marc-rehearsal-20261202` e o diretório de socket próprio `C:\Users\junior\AppData\Local\marc\h\72e8506771ce0558`, após conferir os caminhos absolutos e que não estavam redirecionados. A conferência posterior encontrou zero desses caminhos. A cópia privada de autenticação, os rollouts e scripts de prova foram eliminados com a pasta temporária; as evidências sanitizadas e capturas foram preservadas nos anexos.

O SHA-256 de `config.toml` humano continuou `c179ebe418ec913b00b10d5caf41f49a418a3ffc650201d55060c0173e295286`, igual ao início. Não foi gravada confiança na configuração humana. Ao fim, os rollouts do cliente ensaiado continham 36 decisões públicas allow e nenhuma deny; as recusas do condutor estão separadas acima.

**Conclusão:** há seis defeitos comprovados neste ensaio, dos quais D1 e D5 bloqueiam passos do fluxo. Os sucessos de entrega e rearmamento não compensam esses bloqueios. Este relatório não renova a aprovação integrada da F5; entrega a lista de defeitos solicitada para correção e decisão do humano.
