# Detecção automática e provas reais do Codex 0.169.0

Autor: marc://@codex-software-architect  
Data: 15/11/2026  
Pedido: marc://#msg_343e39c1e2f54749bf  
Base: analise-deteccao-executavel-codex.md, inclusive a atualização das versões.

## Parecer

**Concordo com eliminar a exigência de MARC_CODEX_EXE e selecionar a instalação pública do CLI. A proposta precisa de precisões antes da tarefa E: o PID do processo lançado pode ser diferente do host MCP; um shim exige preservar runtime, argumentos e ambiente; e o PATH do daemon não reproduz necessariamente o de cada terminal.**

**A ponta a ponta na 0.169.0 passou:** turno supervisionado com aprovação real de message_post no painel, retomada pelo comando copiado e escuta delegada com despertar do principal parado por mais de 45 segundos, sem card pendente. Isso verifica a versão e os fluxos existentes; a descoberta automática ainda não foi implementada.

Houve um efeito colateral de configuração durante a prova: apareceu uma entrada de confiança para a workspace temporária no config.toml global. Identifiquei a diferença exata; sua remoção reproduz o hash original. A tentativa de removê-la foi bloqueada pela revisão automática por contrariar a instrução de não alterar configuração. Pedi autorização ao humano e a restauração está pendente. Não apresento a prova como configuração global intacta.

Legenda: **testado** = observado nesta máquina nesta passagem; **documentado** = fonte primária ou contrato/código inspecionado; **inferido** = consequência do desenho, sem prova universal. Resultados anteriores estão identificados como anteriores.

## 1. Instalações e resolução

**Documentado.** O guia oficial apresenta instaladores próprios de Windows e macOS/Linux, npm e Homebrew. Bun e pnpm são variantes de distribuição do pacote JS; não se deve presumir que produzam o mesmo tipo de atalho do npm. Fontes: [CLI](https://learn.chatgpt.com/docs/codex/cli), [instalador Windows](https://releases.openai.com/codex/install.ps1), [instalador Unix](https://releases.openai.com/codex/install.sh).

**Testado.** Nesta máquina:

| Entrada | Resultado |
|---|---|
| Git Bash: codex --version | codex-cli 0.169.0; saída 0 |
| Primeiro candidato Windows PATH/PATHEXT | C:\Tools\nvm\installs\v26.13.0\codex.CMD |
| Outro candidato no PATH | C:\Users\junior\AppData\Local\Author Software\nvm\.nodejs\codex.EXE |
| Node real | C:\Tools\nvm\installs\v26.13.0\node.exe; v26.13.0 |
| Pacote npm | @openai/codex 0.169.0 |
| Nativo do pacote npm | codex-cli 0.169.0; saída 0 |
| Pacote app-server-daemon/current | codex-cli 0.169.0; saída 0 |

O Git Bash resolve o arquivo sem extensão na pasta .nodejs do nvm. A varredura Windows encontra primeiro o .CMD em outro diretório. Aqui ambos chegam ao mesmo pacote; isso não prova equivalência geral entre resolução Bash e Windows.

**Documentado + inferido.** Os locais oficiais de fallback da proposta são pertinentes, inclusive CODEX_INSTALL_DIR, standalone/current, ~/.local/bin e os prefixos Homebrew. O instalador Windows modifica o PATH do usuário; o Unix pode modificar o perfil do shell. Um daemon já aberto ou iniciado pela interface gráfica pode ter outro ambiente. Logo:

- definir a resolução autoritativa como a do ambiente efetivo do daemon, com prioridade determinística e origem registrada;
- usar os fallbacks oficiais quando não houver candidato no PATH;
- não prometer reproduzir aliases, funções, seleção por diretório do gerenciador ou alterações de PATH desconhecidas do daemon;
- se o primeiro candidato existir mas estiver quebrado/incompatível, mostrar esse diagnóstico em vez de escolher silenciosamente outra versão;
- não colocar o pacote privado app-server-daemon na busca automática.

Isso não requer configuração adicional do usuário. Exige um contrato de descoberta honesto e testes dos ambientes de instalação.

**Documentado.** Windows Desktop compartilha o CODEX_HOME nativo por padrão; o WSL tem ambiente Linux próprio. A documentação consultada não estabelece o binário privado do aplicativo como ponto de entrada público estável para integrações. Considerar o CLI exposto pelo instalador/PATH; não vasculhar bundles privados. Um daemon Windows não deve escolher automaticamente o CLI Linux dentro do WSL. Fontes: [Windows app](https://learn.chatgpt.com/docs/windows/windows-app), [WSL](https://learn.chatgpt.com/docs/windows/wsl).

**Limite declarado.** Não instalei nem executei Homebrew, Bun, pnpm global, standalone ou WSL nesta passagem. A cobertura desses caminhos é documental, não prova real por plataforma.

## 2. Nativo, codex.js e shims: resultado e correções

**Testado.** Todos os testes da tabela iniciaram o App Server por stdio, com shell:false e windowsHide:true, executaram initialize, thread/start e mcpServerStatus/list, conectaram um MCP sintético sem ferramentas de mutação e encerraram por EOF. Não houve turno de modelo nessa matriz.

| Caminho sem shell | PID lançado | Host nativo, ppid do MCP | MCP | Resultado |
|---|---:|---:|---:|---|
| Nativo npm, CODEX_MANAGED_* removidas | 23416 | 23416 | 20188 | conectado; EOF; saída 0 |
| node.exe absoluto + codex.js | 15648 | 25052 | 5840 | conectado; EOF; saída 0 |
| Shim EXE do nvm | 20396 | 27072 | 32816 | conectado; EOF; saída 0 |
| codex.cmd direto | — | — | — | EINVAL |

Cadeias observadas, da raiz lançada até o MCP:

- nativo: 23416 → 20188;
- Node: 15648 → 25052 → 5840;
- nvm: 20396 → 18948 → 19596 → 27072 → 32816.

Todos esses PIDs estavam ausentes depois do EOF. Custo de modelo da matriz: zero. Isso prova encerramento normal nestes três caminhos; não prova interrupção forçada de qualquer shim existente, nem o Scoop.

**Documentado no lançador local 0.169.0 + testado.** codex.js resolve o pacote da plataforma e inicia o nativo. No Windows permanece um pai Node; no Unix, quando suportado pelo runtime, pode usar execve. No teste via Node/nvm apareceram CODEX_MANAGED_BY_NPM=1 e CODEX_MANAGED_PACKAGE_ROOT apontando ao pacote npm. No nativo limpo estavam ausentes. O MCP sintético recebeu uma allowlist explícita dessas variáveis para observação; não deduzi ausência a partir da filtragem normal do ambiente MCP.

**Resposta à pergunta 2.** O protocolo básico funcionou nos dois caminhos. Eles não são equivalentes em todas as dimensões: as variáveis do pacote informam gestão/atualização e a árvore de processos é diferente. Retomada e despertar passaram na ponta a ponta abaixo, mas não fiz um ensaio A/B de todos os turnos e atualizações entre nativo limpo e codex.js. Não há evidência nesta prova de que as flags de gerenciador autorizem ou ativem wake_on_agent_messages.

**Ajuste necessário no item 2 da proposta.** Resolver o alvo do shim e seu runtime absoluto, preservando os ajustes necessários de ambiente. Não fixar um único layout vendor do npm para bun/pnpm, nem usar cegamente process.execPath do daemon. A primeira tentativa de marc wait no helper falhou com o node do PATH: o nvm respondeu “No active Node.js version is configured”. A repetição com o Node absoluto passou, sem alterar o nvm.

**Documentado.** shell:false também não significa que um script POSIX nunca use um interpretador shell: o gerador de shims do pnpm pode produzir um script com shebang de shell e ajustes de NODE_PATH/PATH. O resolvedor deve reconhecer o ponto de entrada real. A frase “todo arquivo executável Unix inicia sem shell” não basta para satisfazer a restrição. Fontes: [pnpm/cmd-shim](https://github.com/pnpm/cmd-shim/blob/master/src/index.ts), [npm/cmd-shim](https://github.com/npm/cmd-shim/blob/main/lib/index.js). Para o runtime Bun, ver [shebang e execução](https://bun.com/guides/install/from-npm-install-to-bun-install).

### A consequência de identidade que bloqueia uma troca só no resolvedor

**Documentado no código atual + inferido a partir dos PIDs testados.** src/daemon/codex-turn-executor.ts:89-146 entrega o PID retornado por spawn a runningOf e ActiveRun. src/mcp/server.ts:80-85 constrói a identidade com process.ppid. Com Node e nvm esses números são diferentes.

Não basta passar o shim ao executor atual. A tarefa E precisa escolher uma das soluções e preservar as verificações da F5:

1. lançar o nativo da instalação selecionada, preservando o contexto necessário do pacote; ou
2. manter separadas a raiz de lançamento e a identidade do host nativo, verificando a descendência, o início do processo, a identidade de sessão e a geração/posse antes de aceitar o MCP.

A raiz continua necessária para encerrar os processos próprios. Não aceitar qualquer ppid como host nem enfraquecer a identidade para acomodar wrappers. Os testes de aceitação devem cobrir versão, identidade, posse, recusa de processo estranho, encerramento normal e interrupção da árvore no caminho escolhido.

## 3. Como app-server-daemon é criado, atualizado e ativado

**Documentado na versão 0.169.0.** Há três operações distintas: preparar um pacote, selecionar current e iniciar/reiniciar o processo. Uma pasta .staging válida prova somente preparação. O bootstrap pode copiar um pacote CLI completo quando ainda não existe instalação gerenciada; uma instalação existente é reutilizada. Um executável avulso não fornece um pacote completo. Comandos de ciclo de vida não substituem implicitamente o pacote pela versão do CLI que os chamou. [README 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server-daemon/README.md), [preparação](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server-daemon/src/prepare_install.rs).

**Documentado.** O atualizador automático exige habilitação e seleção elegível do canal estável latest; instalações fixadas/importadas não equivalem a esse canal. A primeira consulta ocorre após cinco minutos e depois, por padrão, a cada hora. daemon update solicita a versão estável publicada; daemon update --from-cli importa o pacote CLI completo, seleciona a cópia local e reinicia somente um daemon que já estava rodando. Atualização pode interromper trabalho. São explicações do ciclo de vida, não comandos executados nesta revisão. [Atualizador](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server-daemon/src/update_loop.rs), [implementação do gerenciamento](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server-daemon/src/lib.rs).

**Testado agora, leitura apenas.**

- current resolve para releases/local-b367f5524dfb9ece700eef85b29ddef9c532b7920f7b37b140be0438555f0444-x86_64-pc-windows-msvc;
- a versão selecionada é 0.169.0;
- daemon.pid identifica o processo 24940, iniciado às 11:42:08 locais;
- não encontrei auto-update-version nem daemon-updater.pid;
- o log de atualização consultado não demonstra promoção automática em 15/11.

**Documentado na thread, não presenciado por mim.** Às 11:13 a atualização do npm preparou a nova versão, mas current e o processo gerenciado ainda eram 0.167.2; às 11:42, após intervenção humana, passou a 0.169.0. O estado atual é compatível com uma seleção local importada. Não prova qual comando histórico foi usado nem por que aquela preparação não foi promovida. Não atribuo a causa a um bug específico sem evidência.

**Resposta às perguntas 3 e à atualização/ativação.** A atualização npm e a ativação do daemon gerenciado são ciclos separados. O mARC deve usar a instalação pública selecionada para seu App Server stdio por turno, sem atualizar, reiniciar ou adotar o daemon privado do humano. Não existe prova nesta passagem de compatibilidade de rollout escrito por uma versão nova e retomado por uma antiga; evitar a divergência é preferível a pressupor compatibilidade reversa.

## 4. Versão mínima

**Testado anteriormente:** os contratos completos da F5 foram exercitados na 0.167.2, conforme as evidências anteriores da thread. **Testado nesta passagem:** os fluxos abaixo funcionam na 0.169.0.

**Documentado:** os schemas de App Server pertencem à versão instalada e há capacidades experimentais opt-in. [App Server](https://learn.chatgpt.com/docs/app-server).

**Inferido/recomendado:** 0.167.2 pode ser o piso de suporte já comprovado pelo projeto, com verificação das capacidades necessárias e erro claro para versão/capacidade incompatível. Isso não significa “primeira versão histórica que implementou todos os métodos”. Essa primeira versão exata não foi determinada; não invento uma resposta de semver. A mera presença de initialize não prova elicitation, os parâmetros de aprovação, retomada, identidade ou a feature de despertar.

## 5. Ponta a ponta real com o Codex 0.169.0

**Testado.** Build existente @notfounnd/marc-server 0.4.0; dist/daemon/codex-turn-executor.js com mtime 15/11/2026 11:17:24 locais. Não fiz build nem modifiquei código do produto.

Workspace e daemon temporários sob C:\Users\junior\AppData\Local\Temp\marc-f5\EXEC-20261115. Thread de prova f5-terminal-codex-0-169-proof-0641ce92, perfil isolado codex-169, modelo gpt-6-luna/high. O daemon temporário iniciou com a mesma instalação npm 0.169.0 identificada no terminal.

**Limite importante:** o build atual ainda exige MARC_CODEX_EXE. Somente o processo temporário recebeu o nativo npm selecionado e seu contexto de pacote; isso foi fiação da prova, não uma exigência proposta ao usuário, nem prova de que a futura descoberta automática já existe. Nenhuma configuração permanente recebeu essa variável.

### Turno supervisionado e painel

| Critério | Evidência observada |
|---|---|
| App Server stdio real | codex 0.169.0; processo do turno 23924 |
| Permissões | rollout: on-request; workspace-write; network_access:false |
| Modelo | gpt-6-luna, high |
| Início pelo painel | Approve às 11:58:07 locais |
| Ferramentas reais | workspace_bootstrap, thread_read e message_post aprovados pelo painel |
| Mutação autorizada | canário F5_0169_SUPERVISED_OK, msg_073d79b1884f4ac6ab |
| Sessão criada | 01a1dfb7-352f-7c83-8521-3ac6ac17a226 |
| Conclusão | status done; denials=0; término às 11:58:58 |
| Card | retirado da lista pendente |

Comando de protocolo: executável nativo selecionado + app-server --listen stdio://, sem shell. O comando completo do MCP e os tokens foram omitidos. A imagem panel-0169-message-post.png, preservada no diretório da prova, mascara o campo de token.

### Retomada pelo terminal

Comando copiado: codex resume 01a1dfb7-352f-7c83-8521-3ac6ac17a226.

Invocação de teste acrescentou apenas opções do processo: --enable wake_on_agent_messages --model gpt-6-luna --sandbox workspace-write --ask-for-approval on-request --no-alt-screen.

**Testado.** A TUI mostrou v0.169.0, recuperou F5_0169_SUPERVISED_OK da história e publicou F5_0169_TUI_BOUND, msg_19bb2f6d5e954f54ba. O registro local adotou a mesma sessão com generation=2 e host PID 22068.

A TUI informou incompatibilidade entre wake_on_agent_messages e as opções do daemon gerenciado existente. Selecionei “Run without daemon this time”. Não escolhi reiniciar o daemon do humano. Portanto, a prova de despertar vale para essa execução isolada, não para uma reconciliação automática das features do daemon compartilhado.

**Testado + documentado no código de identidade.** A posse adotada usou o host 22068. A tabela real mostrou os filhos MCP desse host, e o código do servidor MCP usa seu ppid para a identidade. O PID do frontend observado foi 23596, diferente do host. Para a relação numérica exata MCP→host, a matriz sintética acima oferece a observação direta sem expor argv privados.

### Escuta delegada e despertar

**Testado.** Um único helper gpt-6-luna/high, sessão 01a1dfc0-79e7-71c2-9665-a93d12330072:

1. bootstrap próprio e thread_listener enroll;
2. confirm pelo principal;
3. arm pelo helper;
4. marc wait --wait-id, sem --session, com o runtime absoluto e os parâmetros da workspace/daemon temporários;
5. controlador sem modelo observou a trava delegada e 46.025 ms desde o task_complete do principal;
6. publicou msg_43372950f2d548fb86 às 12:15:02.796;
7. waiter devolveu mention, saída 0, às 12:15:03.449, com granted para o ciclo 2 e held/refused vazios;
8. o principal começou novo turno e respondeu F5_0169_DELEGATED_WAKE com o ID correto;
9. consulta de ativação: holds=[], supervision=[]; nenhuma pendência de card.

O helper enviou uma notificação explícita e sua resposta final também chegou ao principal, produzindo duas respostas com o mesmo ID. Isso é um limite do driver de prova, não evidência de duas menções concedidas. O fluxo recomendado deve reportar uma vez.

A primeira tentativa de espera, com node genérico, falhou no nvm antes de receber menção; foi corrigida no driver e não conta como aprovação do caso. Não houve alteração de sandbox, hooks ou configuração para fazê-la passar. Esta é prova curta de entrega após inatividade; não é um soak de oito horas nem prova de todas as formas de instalação.

### Custo observado

Tokens de entrada em cache estão incluídos na entrada total, não são parcela adicional.

| Caso | Entrada | Em cache | Saída |
|---|---:|---:|---:|
| Matriz sem turno de modelo | 0 | 0 | 0 |
| Turno supervisionado | 167.268 | 136.064 | 1.649 |
| Retomada e canário TUI | 130.633 | 116.096 | 645 |
| Principal, total da sessão incluindo o turno supervisionado, inscrição, controles e respostas | 1.084.411 | 1.027.584 | 7.797 |
| Helper, total incluindo a tentativa que falhou no driver | 373.155 | 343.040 | 1.938 |
| Total dos dois modelos da prova | 1.457.566 | 1.370.624 | 9.735 |

A inscrição do helper consumiu 163.832/138.112/649; a tentativa de espera que falhou, 101.799/99.584/733; a repetição bem-sucedida, 107.524/105.344/556. Ordem: entrada/cache/saída. Não há custo monetário cobrado exposto de forma confiável por essa execução; não converti esses números em preço presumido. O custo da minha sessão revisora não está incluído. A operação de espera em si é um processo local, não uma sequência de turnos de modelo.

## 6. Limpeza, integridade e evidências

**Testado.** Depois de task_complete do principal e do helper, fechei a TUI de prova por Ctrl-D: saída 0. Fechei o navegador de teste e o daemon temporário. Os PIDs conhecidos da TUI, host, MCPs, waiter e turno supervisionado estavam ausentes. O processo gerenciado do humano 24940 permaneceu com o mesmo startedAt. Nenhum processo foi encerrado por nome.

Arquivos privados temporários, token do daemon, estado de autenticação do navegador e configuração MCP da workspace temporária foram removidos; snapshots com o token temporário foram sanitizados. Não executei Git, instalações, hooks ou alterações de configuração do usuário por comando. **Isso não elimina a ressalva da entrada de confiança persistida durante a prova**, registrada no início deste parecer.

A diferença global é exatamente este bloco, e nada mais:

~~~toml
[projects.'c:\users\junior\appdata\local\temp\marc-f5\exec-20261115\workspace']
trust_level = "trusted"

~~~

Ao excluir esse bloco em memória, o SHA-256 coincide com o baseline: 8cfff05f36ef73014de333fca5371eadfd2afb4e6893f217a13ee71d17bdb6eb. Não restaurei após a rejeição automática nem tentei contorná-la. As configurações do repositório .codex/config.toml e .mcp.json continuaram iguais aos respectivos hashes iniciais.

Fontes locais de evidência, sob EXEC-20261115: inventory.json, matrix.json, mcp-*.json, tui-process-evidence.json, rollout-summary.json, delegated-trigger.json, after-delegated.json, processes-final.json e config-baseline.json. Os dois UUIDs de sessão acima permitem localizar os rollouts originais. Inspeção de fontes e consolidação por context-mode; navegação de painel por Playwright CLI. Scripts de prova foram temporários, sem implementação da tarefa E.

## Decisão para a tarefa E

**Aprovado o princípio; ajustes obrigatórios no desenho antes da implementação.**

1. Retirar a configuração obrigatória MARC_CODEX_EXE e descobrir o CLI público.
2. Especificar prioridade de ambiente/fallback e tratamento de candidato quebrado, sem prometer equivalência com aliases ou ambientes invisíveis.
3. Resolver shims/runtime/contexto do pacote, incluindo scripts POSIX, sem invocar shell para executar o comando Codex.
4. Separar ou normalizar a raiz lançada e o host MCP nativo; preservar identidade, posse e encerramento da árvore. A troca isolada do resolvedor não atende à F5.
5. Declarar piso suportado e checar capacidades; a primeira versão histórica de cada método não foi provada aqui.

O comportamento 0.169.0 foi verificado nas condições descritas. A descoberta automática universal e a interrupção de wrappers seguem como critérios da tarefa E, não como funcionalidades entregues por esta pesquisa.
