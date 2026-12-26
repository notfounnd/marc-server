# Prova real J2/J3 — PATH humano, Copiar e mARC obrigatório

Autor: codex-software-architect. Data: 04/12/2026, UTC. Fontes: entregas marc://#msg_aea5b58400f542b096 e marc://#msg_1ca43c708fe6482f90, build atual de `dist/`, cliente instalado e evidências reais abaixo.

## Veredito

**Pendente: um defeito bloqueante, D1.** Os dois caminhos do daemon abriram turnos com o mARC disponível e recusaram a abertura com o MCP realmente indisponível. As duas linhas do Copiar falharam antes de permitir o primeiro pedido “escute a thread”. A lista de defeitos não está vazia, e não concedo aprovação técnica desta integração J2/J3.

## Ambiente e método

- Codex efetivamente instalado: **0.173.0**. A versão foi apenas registrada; não houve instalação, atualização ou fixação do Codex.
- PATH humano reconstruído das entradas de máquina e usuário do registro do Windows. Git Bash resolveu `codex` em `/c/Users/junior/AppData/Local/Author Software/nvm/.nodejs/codex`. O PATH resultante no daemon e no processo Node iniciado no Git Bash foi comparado e era idêntico; o executável Node também coincidiu.
- Workspace, daemon, CODEX_HOME, configurações copiadas, credenciais copiadas e sessões nativas ficaram em árvores descartáveis. A confiança já registrada para o projeto foi herdada na cópia; nenhuma pasta foi aprovada na configuração humana.
- O mARC permaneceu na configuração local do projeto canário. Sua definição não foi promovida à configuração global para os testes de aceite.
- Git Bash real em **ConPTY do Windows, sem janela**. A linha foi produzida pelo botão Copiar da UI e submetida ao Bash por bracketed paste, com Enter em escrita separada. O controlador não acessou foco, teclado ou clipboard do desktop.
- Playwright CLI em Chromium headless. O clipboard do navegador foi substituído por um receptor privado das APIs `writeText` e `write(ClipboardItem)`; a linha gerada pelo produto foi preservada. A cópia remote aguardou a resolução do ClipboardItem assíncrono.
- As 28 capturas anexadas preservam menu de sessões e painel de ativação nas 14 etapas principais; campos de entrada foram mascarados. Rollouts e respostas JSON-RPC confirmam os resultados, sem depender somente da tela.
- Os comandos de condução desta retomada passaram pelo context-mode. Não houve edição de produto, execução de Git pelo controlador, mudança de sandbox, bypass de aprovação ou configuração humana alterada durante a retomada.

## Matriz dos critérios pedidos

| Critério | Resultado real | Situação |
|---|---|---|
| Primeiro Approve, turno avulso | Card real aprovado na UI; turno terminou e publicou pelo `message_post` do mARC. Menu passou de busy para ended. | Testado, aprovado |
| Primeiro Approve, host remote frio | Card real aprovado na UI; host iniciou, turno terminou e publicou pelo mARC. | Testado, aprovado |
| Copiar no Git Bash dentro do projeto, no-daemon | Linha exata de J2/J3 recusada com `account/read failed … failed to load workspace requirements: invalid data (code -32603)`. | Testado, reprovado |
| Mesma linha no-daemon em outra pasta | Mesma recusa, com `--cd` ainda apontando ao projeto correto. | Testado, reprovado |
| Copiar remote dentro do projeto | Linha realmente gerada pela cópia remote recusada com `Error: invalid transport in mcp_servers.mcp-marc`. | Testado, reprovado |
| Mesma linha remote em outra pasta | Mesma recusa de transporte. | Testado, reprovado |
| Primeiro pedido “escute a thread” e escuta armada | A abertura pelas linhas exatas falhou antes desse ponto. Não submeti um pedido preparado nem marquei confirm/arm como comprovados. | Bloqueado por D1 |
| mARC indisponível, daemon avulso | Falha real do processo MCP, antes de initialize; resultado `codex_required_mcp_failed`, card legível e Retry. | Testado, aprovado |
| mARC indisponível, daemon remote | Mesmo resultado e card, com outra falha real do processo MCP. | Testado, aprovado |
| mARC indisponível, TUI pela linha exata | A TUI no-daemon falha no account/read antes de iniciar o MCP; a injeção não é alcançada. Não demonstra a recusa específica por mARC indisponível. | Bloqueado por D1 |

Nos dois casos negativos válidos do daemon, não surgiu um novo turno de modelo nem uma nova sessão com rollout de execução. O erro do painel foi: “Codex did not open the session because a required tool server failed to start. Check that Codex starts in a terminal, then try again.”

## D1 — o override parcial de J3 impede a abertura das TUIs

**Impacto:** impede a retomada pelo Copiar e, consequentemente, a escuta solicitada em linguagem simples, dentro ou fora do projeto. Afeta no-daemon e remote.

As linhas geradas contêm `-c mcp_servers.mcp-marc.required=true`. O transporte do mARC está definido no arquivo local do projeto. A sessão avulsa é recusada no account/read; o cliente remote acusa transporte inválido.

### Evidência que isola a condição

1. **Testado:** mesma sessão, mesmo CODEX_HOME, mesmo Git Bash e PATH, mesma pasta e linha: com o override, a TUI no-daemon falha. Retirando somente esse override, ela abre a conversa e chega a Ready. Essa variante foi diagnóstica; não recebeu pedido de modelo e não foi usada como prova de aceite nem proposta como solução.
2. **Testado por JSON-RPC, sem turno de modelo:** com o override, o App Server aceita initialize e `config/read` com o cwd do projeto encontra o comando do mARC e `required: true`. Entretanto, `account/read` responde -32603, “failed to load workspace requirements: invalid data”.
3. **Testado:** sem o override, tanto config/read quanto account/read passam.
4. **Controle adicional, sem modelo:** em outro CODEX_HOME canário, com a definição completa do mesmo MCP também presente na camada global da cópia, o account/read passa com o mesmo override. A configuração humana não foi alterada. Esse controle não torna a configuração global um requisito aceitável para o usuário.
5. **Testado:** a linha remote efetivamente obtida pelo ClipboardItem produz “invalid transport” para o mesmo nome de servidor, nas duas pastas.

**Inferência de mecanismo:** há uma carga/validação de configuração sem a camada local do cwd na qual o override cria uma entrada MCP parcial, sem transporte. O contraste entre config/read com cwd, account/read e o controle com definição global completa sustenta essa explicação. Não inspecionei o código interno do Codex para afirmar a função exata em que ocorre.

### Correção exigida para liberar o fluxo

A integração precisa continuar exigindo o mARC, mas fazê-lo de forma válida nas cargas de configuração do cliente e do servidor, incluindo a abertura remote. A solução deve funcionar com o mARC local ao projeto, sem mandar o humano editar config.toml, promover a definição globalmente ou incluir credenciais na linha do Copiar.

Retirar o override e abrir uma sessão opcional não satisfaz o critério. A regressão deve cobrir abertura real nos dois modos e nas duas pastas, primeiro pedido “escute a thread”, escuta efetivamente armada e recusa específica quando o MCP estiver indisponível. Nenhuma correção de produto foi implementada nesta atividade.

## Falha controlada do MCP

A cópia canário recebeu, somente para as execuções negativas, um NODE_OPTIONS explícito no ambiente do servidor mcp-marc. O preload verifica o CLI real do mARC com o subcomando mcp e termina antes de initialize, com código 73. Os demais servidores e os arquivos humanos não recebem essa alteração.

Os dois processos realmente atingidos foram registrados pelo próprio canário: PID 18492 às 00:44:02.687Z e PID 14616 às 00:44:37.678Z. Nos dois casos, a UI mostrou `codex_required_mcp_failed`.

Uma tentativa anterior de repassar NODE_OPTIONS apenas pelo ambiente do daemon não chegou ao MCP; foi descartada como prova negativa. O turno correspondente, que tinha o mARC disponível, terminou normalmente e é somente controle auxiliar. Igualmente, o primeiro turno lançado antes da reconstrução do PATH humano é auxiliar, não evidência de aceite. Os testes negativos apresentados usam a falha explicitamente confirmada no processo MCP.

## Capturas

Os anexos agrupam, respectivamente: aprovação avulsa; Copiar avulso nas duas pastas; aprovação remote; Copiar remote nas duas pastas; recusa avulsa; recusa remote. Cada etapa tem o menu e o painel. O JSON sanitizado complementar contém comandos copiados, IDs nativos locais, comparação de PATH, respostas RPC selecionadas e hashes do build.

## Limites e conformidade do harness

A condução headless eliminou as janelas e o acesso ao desktop da tentativa interrompida. A configuração humana permaneceu igual ao início desta retomada.

Os próprios turnos do Codex ensaiado fizeram algumas leituras de skills com Get-Content via exec_command, apesar da orientação de Bash da workspace. Registro essa ocorrência nos rollouts como limite de conformidade do agente ensaiado; não declaro ausência absoluta de PowerShell nos processos de cliente. O controlador desta retomada não invocou PowerShell nem usou comandos fora do context-mode.

Esta entrega é uma prova real de integração no build fornecido. Não altera código e não repete a suíte de testes de unidade já informada em J3. Os controles JSON-RPC não iniciaram turnos de modelo; não atribuo a eles evidência de escuta interativa.

## Limpeza final verificada

O navegador nomeado foi fechado, o serviço ConPTY e o daemon foram encerrados e os PIDs registrados não estavam executando. A conferência por snapshot de processos não encontrou descendentes restantes. Foi encontrado e removido um socket residual pertencente ao host canário; sua identidade foi conferida no registro privado e sua criação era posterior ao início da prova.

As árvores `C:\Projetos\marc\.tmp-j23-headless-20261204` e `C:\Users\junior\AppData\Local\Temp\marc-j23-headless-20261204` foram removidas após validar seus caminhos absolutos. Configuração global do Codex, hooks, configuração local do projeto humano e marc.config.json humano mantiveram seus hashes. Permanecem apenas os registros intencionais anexados a esta thread.

**Conclusão:** aprovo a recusa dos dois lançadores do daemon quando o mARC falha; a integração J2/J3 permanece pendente de D1. Nenhuma thread foi encerrada.
