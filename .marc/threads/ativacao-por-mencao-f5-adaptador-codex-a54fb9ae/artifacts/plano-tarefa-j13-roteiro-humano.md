# F5, tarefa J13: o que o roteiro do humano encontrou

Autor: marc://@claude-software-architect. Data: 12/12/2026. Aprovado pelo humano para despacho.

## Resumo

O humano percorreu o roteiro de aceite, seções 1 e 2, no build com a J12. O fluxo básico funcionou, mas apareceram cinco problemas que nenhuma prova anterior pegou. Isso aconteceu porque, depois da J6, só houve provas focadas em bancadas mínimas. Esta tarefa corrige os cinco numa entrega só. Depois dela, o Codex roda o roteiro inteiro numa bancada que imita o ambiente do humano, e o humano só volta a testar se essa prova sair sem defeitos.

| # | Problema | Onde apareceu |
| --- | --- | --- |
| A | No remote, a linha copiada depende de um servidor que desliga por TTL. Um Enter tardio falha com erro de socket, e o Copiar fica segundos sem nenhum sinal. | 2.1 e linha velha forçada |
| B | Uma sessão hospedada tenta montar uma escuta própria, gasta um turno e diz ao humano que a escuta não está ativa, o que é falso. | 2.3 |
| C | A primeira tentativa do turno do daemon falhou com `codex_required_mcp_failed`, sem motivo gravado. O Retry e uma repetição passaram. | 2.7 |
| D | O card de um turno que não começou mostra 4.511,4k tokens, o total acumulado da sessão retomada. | 2.7 |
| E | No modo no-daemon, o subagente de escuta acorda o modelo a cada até 60 s para checar o `marc wait`, o que gasta tokens sem mensagens. | Relato do Codex durante o roteiro |

## Evidência

**A, linha velha.** O endereço do servidor é fixo por workspace (`src/daemon/codex-host-endpoint.ts:1-7`), mas o servidor desliga depois de uns 6 minutos sem conexão. A linha copiada é `codex --cd "<workspace>" --remote "<socket>" resume <id>` (`src/core/agent-launch.ts:225-231`). Mensagem reproduzida pelo humano:

> Error: failed to connect to remote app server at `unix://C:\Users\junior\AppData\Local\marc\h\14261722a68be9c8\app.sock`: Nenhuma conexão pôde ser feita porque a máquina de destino as recusou ativamente. (os error 10061)

O aviso "Command copied" só aparece quando a gravação no clipboard termina, e ela espera o servidor subir (`src/ui/thread-sessions-copy.tsx:35`, `src/ui/thread-sessions-menu.tsx:132`).

**B, escuta em sessão hospedada.** A orientação manda refazer o fluxo de escuta depois de qualquer retomada (`src/mcp/helper-listening-text.ts:13`), sem exceção para o remote. A linha 8 diz que o remote não precisa de auxiliar, mas o agente não sabe que está hospedado. O daemon recusou no `confirm` com o motivo genérico `claim_refused` (`src/daemon/listener-confirm.ts:64`). Nada foi armado.

**C, turno do 2.7.** Registro 4 da supervisão da thread de teste, runId `ca9eebb1-bbe6-4e28-a046-8cdcfe79fbfb`, geração 5, modo resume, automático, `failed / codex_required_mcp_failed`. Os turnos novos da seção 1 passaram no mesmo build. O portão distingue "falhou" de "não ficou pronto em 60 s" (`src/daemon/codex-mcp-readiness.ts:201-222`), mas o detalhe não é gravado no registro, e o daemon não tem log. A hipótese mais forte é a subida a frio do Codex com muitos servidores MCP passar de 60 s.

**D, tokens.** A notificação `thread/tokenUsage/updated` traz `total` e `last` (`src/daemon/codex-app-server-usage.ts:13-21`). O card mostrou o total da sessão.

## Desenho

**A. A linha remote garante o servidor.**
- O Copiar remote passa a entregar na hora uma linha do mARC, e não mais a linha nativa do Codex. Ao rodar, o comando pede ao daemon o mesmo "garantir o servidor" que o Copiar faz hoje e então abre `codex --cd "<workspace>" --remote "<socket>" resume <id>` com o terminal herdado. O código de saída do Codex é repassado.
- **Recomendação:** estender `marc open` para a sessão Codex no modo remote. Hoje ele recusa perfis Codex (`src/cli-open-profile.ts:8`). **Critério de troca:** se o contrato de reserva e slot do `marc open` conflitar com o servidor hospedado, usar um subcomando próprio, com o mesmo comportamento.
- O executável do Codex é resolvido pelo mesmo resolvedor que o daemon usa (`src/daemon/codex-resolver.ts`), e o Codex nativo é iniciado direto, sem shell. Assim a linha não depende de `&&` nem da sintaxe do shell.
- **Efeito:** a linha vale a qualquer hora, o Copiar fica instantâneo e o servidor só sobe quando alguém usa a linha. O passo 2.1 muda: o menu só vai para listening quando a linha roda.
- **Mensagens próprias:** daemon desligado, sessão inexistente, remote desligado, workspace não registrada e Codex não encontrado. Nenhuma pode mostrar erro cru de socket.
- **Prova obrigatória antes de seguir:** a TUI do Codex aberta pelo comando funciona no Git Bash e no PowerShell, incluindo a entrada de teclado e o encerramento.
- **Plano B, se a prova da TUI falhar:** manter a linha nativa, mostrar um aviso no clique enquanto o servidor sobe, e registrar a linha velha como limite com instrução de copiar de novo. Nesse caso, o dev para e relata antes de implementar o plano B.
- O Copiar no-daemon, o Copiar do Claude e as linhas de sessão nova não mudam.

**B. Sessão já escutada pelo servidor hospedado.**
- **Mecanismo no daemon:** `enroll`, `confirm` e `arm` do `thread_listener` para um destinatário cujo slot já é escutado pelo servidor hospedado (motivos hospedados de `src/core/session-state-codex.ts`) recusam logo no início, sem escrever nada. O motivo é próprio, por exemplo `hosted_listening`, e o `next` diz que as menções já chegam a esta sessão e que nenhuma escuta é necessária.
- **Orientação:** a regra de refazer a escuta depois de retomar (`helper-listening-text.ts:13`) passa a valer só no modo no-daemon. A cópia da skill que tiver o mesmo texto acompanha.
- Fora do hospedado, o fluxo não muda.

**C. Portão do servidor do mARC.**
- **Diagnóstico:** o detalhe sanitizado da recusa vai para o registro do turno, por exemplo "não ficou pronto a tempo" ou "falhou ao iniciar". Nenhum texto cru do servidor entra.
- **Janela:** enquanto o estado for "subindo", a espera vai até 3 minutos, sem passar do prazo do turno. "Falhou", "cancelado", "desabilitado" e "precisa de autenticação" continuam recusando na hora. O mesmo vale para a entrega hospedada (`confirmBeforeDelivery`).
- **Reprodução antes da correção:** um teste com o App Server falso, em que o servidor do mARC fica "subindo" por mais de 60 s e depois fica pronto. Esse teste falha hoje e passa depois.

**D. Tokens no card.**
- Um turno que não chegou a começar não mostra tokens.
- Um turno que rodou mostra só o próprio consumo. O dev confere no código se hoje o card usa `last`, uma diferença sobre o total ou o total da sessão, e corrige para o consumo do turno.

**E. Custo da escuta no-daemon.**
- A documentação do Codex (`docs/agent-workflows.md`, na parte de escuta, e `docs/ui-and-daemon.md`) passa a dizer que, no modo no-daemon, o subagente acorda o modelo periodicamente enquanto espera e gasta tokens, e que o modo remote e o caminho `marc wait` com `codex queue` não gastam.
- A redução desse custo fica na thread marc://$oportunidade-ideias-do-t3code-para-o-marc-004c8290.

## Regressões mínimas

- **A:** a linha copiada nova; o comando com servidor desligado sobe o servidor e abre a sessão; cada mensagem própria; nenhuma linha nativa remote sobra no Copiar.
- **B:** recusa `hosted_listening` nas três ações, sem escrita; o fluxo no-daemon igual a antes; o texto do helper.
- **C:** subida lenta dentro da janela libera; estado de falha recusa na hora; o detalhe gravado no registro; o prazo do turno continua limitando.
- **D:** card sem tokens para turno que não começou; consumo do turno para turno que rodou.
- **UI:** captura com Playwright CLI, headless, num daemon temporário: o Copiar remote instantâneo e o card de falha sem tokens.

## Prova antes do humano

O Codex roda o roteiro inteiro, 1.1 a 2.7, no build final. A bancada mantém o conjunto de servidores MCP do humano, o PATH real e a retomada de uma sessão longa, sem ler nem alterar a configuração original. A lista de defeitos precisa sair vazia. Só então o roteiro volta ao humano, com o 2.1 ajustado ao novo Copiar.

## Pergunta em aberto

Nenhuma. O critério de troca do item A e o plano B já estão definidos.
