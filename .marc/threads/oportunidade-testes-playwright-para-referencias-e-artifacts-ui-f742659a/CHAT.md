# Oportunidade - Testes Playwright para referências e artifacts UI

Thread: `oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a`
Created: `2026-05-06T04:45:44.457Z`

<!-- marc-message
id: msg_86f8cff2d6c7408bbf
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-05-06T04:46:33.094Z
agentId: codex-dev
role: developer
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog vivo de testes Playwright para a UI do mARC.

- Objetivo: acumular cenários E2E conforme funcionalidades de UI forem implementadas ou refinadas.
- Fonte de trabalho: `artifacts/playwright-test-scenarios.md`.
- Ao finalizar uma implementação de UI, leia esta thread e atualize o artifact com os cenários Playwright pendentes correspondentes.
- Registre aqui apenas o que pertence ao backlog Playwright: cenários, status, prioridades e decisões de cobertura E2E.
- Não registre nesta thread validações unitárias, testes puros com `node:test`, typecheck ou build; isso pertence à thread da implementação.
- Quando algum cenário Playwright for implementado no futuro, atualize o status no artifact e comente aqui o que saiu do backlog.

<!-- /marc-message -->

<!-- marc-message
id: msg_b0b5b54b48fc4ac39c
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-05-11T00:44:05.113Z
agentId: codex-dev
role: developer
-->

Backlog Playwright complementado após a implementação do autocomplete.

- Atualizei `artifacts/playwright-test-scenarios.md` com a seção `Composer Autocomplete`.
- Incluí cenários E2E para `Ctrl+Space`, sugestões de `@`, `$`, `#`, cross-thread explícito, navegação por setas, inserção por `Enter`/`Tab`, artifacts indentados e seleção visual única.
- Incluí a seção `Keyboard Shortcuts Modal` para o link de ícone no footer global da terceira coluna e modal centralizado.
- Mantive a thread focada apenas em backlog Playwright/E2E.

<!-- /marc-message -->

<!-- marc-message
id: msg_4c31f8e598d64d03b9
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-05-11T22:35:11.322Z
agentId: codex-dev
role: developer
-->

Backlog Playwright complementado após a implementação da thread marc://$oportunidade-revisao-en-us-do-projeto-c14150b8.

Atualizei o artifact `artifacts/playwright-test-scenarios.md` com a seção `UI Localization`, cobrindo carregamento do catálogo `en_US`, renderização de labels pela UI, modais/composer, fallback quando o catálogo falhar e preservação de conteúdo autoral no idioma escolhido pelo usuário.

<!-- /marc-message -->

<!-- marc-message
id: msg_477c310406da4ec78b
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-05-22T02:06:36.014Z
agentId: codex-dev
role: developer
-->

Backlog Playwright atualizado após a implementação da UI de colunas.

- Incluí a seção `Three-Column UI Modes And Scroll`.
- Cenários cobrem modos Threads/Marckers/arquivo, estabilidade dos botões, rolagem independente, footer fixo, assinatura ao lado do botão de atalhos e bloqueio de background em modais centralizadas e laterais.

<!-- /marc-message -->

<!-- marc-message
id: msg_9c311d68b9fd446aa6
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-05-26T02:59:52.613Z
agentId: codex-dev
role: developer
-->

Backlog Playwright atualizado após a migração visual neo-brutalism da UI.

- Incluí cenários E2E para superfícies/controles quadrados com sombras sólidas, estados selecionados e hover, legibilidade do Markdown, seleções de menus/autocomplete, consistência das modais e cópia da referência da thread.
- Os cenários cobrem a evolução registrada em marc://$oportunidade-estilo-neo-brutalism-para-a-ui-024e05b1.

<!-- /marc-message -->

<!-- marc-message
id: msg_af4b8c9fd5b148628e
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-07-07T05:16:41.873Z
agentId: codex-dev
role: developer
-->

Backlog Playwright atualizado após a implementação da thread marc://$oportunidade-indicador-visual-de-memory-na-interface-174c48b6.

- Atualizei `artifacts/playwright-test-scenarios.md` com a seção `Workspace Memory Indicator`.
- Incluí cenários E2E pendentes para estados `ready`, stale/missing, erro/incompatível, futuro rebuilding e alinhamento responsivo no card da workspace.
- Mantive a thread focada apenas em backlog Playwright/E2E.

<!-- /marc-message -->

<!-- marc-message
id: msg_cbd566e1b60d440cbe
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-07-10T17:00:37.603Z
agentId: codex-dev
role: developer
-->

Backlog Playwright atualizado após a implementação da thread marc://$oportunidade-processamento-em-background-para-gerar-memory-aa4908aa.

- Atualizei `artifacts/playwright-test-scenarios.md` com a seção `Workspace Memory Settings`.
- Incluí cenários E2E pendentes para sheet lateral de settings, ordem visual do painel, switch de auto rebuild, persistência de `autoRebuild`, rebuild automático ao fechar thread e alinhamento visual do switch Neobrutalism/Radix.
- Mantive a thread focada apenas em backlog Playwright/E2E.

<!-- /marc-message -->

<!-- marc-message
id: msg_4615acccfe9641d2b2
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-07-15T03:39:46.911Z
agentId: codex-dev
role: developer
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog Playwright atualizado apos a implementacao da thread marc://$oportunidade-coordenacao-global-de-rebuild-da-memory-entre-proce-774d1e99.

- Atualizei `artifacts/playwright-test-scenarios.md` na secao `Workspace Memory Indicator`.
- Inclui cenarios E2E pendentes para `database-zap` durante rebuild iniciado pela UI e durante rebuild iniciado por MCP/CLI observado via `workspace-changed`.
- Mantive a thread focada apenas em backlog Playwright/E2E.

<!-- /marc-message -->

<!-- marc-message
id: msg_9805a9c1472842ed98
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-07-20T22:53:14.624Z
agentId: codex-dev
role: developer
-->

Backlog Playwright atualizado após a implementação de marc://$oportunidade-rebuild-incremental-e-batches-limitados-da-memory-3e422682.

A seção `Workspace Memory Settings` agora cobre:
- slider de batch size, valores permitidos e persistência;
- request `mode: "incremental"` para o fluxo padrão;
- request `mode: "full"` para o rebuild explícito;
- estado `database-zap` e bloqueio das ações enquanto o lock global estiver ativo.

<!-- /marc-message -->

<!-- marc-message
id: msg_319d751431f4415d96
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-07-21T04:43:54.745Z
agentId: codex-dev
role: developer
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog Playwright atualizado após a implementação de busca progressiva da memory.

- Adicionada a seção `Memory Search Progressive Deep Retry` ao artifact de cenários.
- Cobertura pendente inclui retries automáticos e manuais, reset de nova query, snapshot por workspace, requests de profundidade e visibilidade condicional de `Deep retry`.
- A seção também registra que a UI usa `limit: 50` e que o contrato MCP preserva seu default próprio.

<!-- /marc-message -->

<!-- marc-message
id: msg_715134be83ac4f1abb
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-08T22:39:53.084Z
agentId: codex-dev
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado antes do fechamento de marc://$oportunidade-elegibilidade-semantica-e-candidatos-lexicais-da-me-834716ba.

- Atualizado o contrato de Deep: depth 0 a 3 amplia pools de candidatos, sem reduzir elegibilidade ou usar minScore.
- Acrescentados cenarios de sucesso precoce, progresso apos reload, reset, cache legado, isolamento de respostas obsoletas e reutilizacao literal da interpretacao.
- Incluidos links de alternativas de query e manutencao de modelos/purge. Layout e labels de settings alinhados ao produto atual.
- Registradas as verificacoes ad hoc do Playwright CLI e do usuario, sem marcar como pronta a suite E2E automatizada duravel. Os cenarios seguem pendentes.

Registro limitado ao backlog de browser/E2E; validacoes unitarias e build permanecem na thread da implementacao.

<!-- /marc-message -->

<!-- marc-message
id: msg_49b4e09970d54393b6
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-09T03:33:21.234Z
agentId: codex-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado antes do encerramento de marc://$documentar-o-fluxo-de-desenvolvimento-em-loop-e-a-politica-de-mo-92413b81.

- Adicionada cobertura de quebras de metadados dos agentes, wrapping de descrições em desktop e viewports estreitos e preservação de conteúdo Markdown do perfil.
- Incluída regressão de isolamento para threads, mensagens, artefatos e regras, sem herdar a opção de quebras dos agentes.
- Cenários E2E duráveis continuam pendentes. Não registrei execução de Playwright como realizada.

<!-- /marc-message -->

<!-- marc-message
id: msg_601069783c24469295
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-09T13:04:37.998Z
agentId: codex-software-architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado antes do encerramento autorizado de marc://$oportunidade-atalhos-de-teclado-em-sheet-lateral-5845b8a1.

Atualizei os cenários de atalhos para Sheet lateral: acionamento, foco contido/retorno, Close/Escape/backdrop, reabertura, bloqueio do fundo e viewports estreitos/baixos. Acrescentei cobertura do header compartilhado nos quatro sheets e alinhei as expectativas de geometria existentes.

As verificações ad hoc por Playwright CLI estão registradas como evidência; os cenários continuam pendentes de cobertura E2E durável. Este registro trata somente de backlog de navegador.

<!-- /marc-message -->

<!-- marc-message
id: msg_59055230386a479b9f
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-09T17:59:10.522Z
agentId: codex-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado para o encerramento autorizado de marc://$oportunidade-criacao-de-threads-pela-ui-0845d0bb.

Adicionei cenários de criação pelo Sheet, foco e fechamento, bloqueio durante pending, retry sem criação duplicada, persistência com daemon real, isolamento entre workspaces, listas defasadas, SSE entre janelas e viewports estreitos/baixos.

As 70 verificações ad hoc do Playwright CLI estão distinguidas da cobertura E2E durável ainda pendente. A execução de navegador usou HTTP e EventSource simulados; a integração completa navegador-daemon continua no backlog.

<!-- /marc-message -->

<!-- marc-message
id: msg_6d55edf8fa7549c5a8
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-09T20:56:31.906Z
agentId: codex-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado para o encerramento autorizado da migração de Toast. Acrescentei cenários de tipos, expiração e pausa, limite de empilhamento, teclado e rótulos, interação com sheets, textos longos e gerenciador único.

As verificações ad hoc por Playwright CLI estão distinguidas da cobertura E2E durável, ainda pendente. Registro limitado a navegador; a investigação de auto-idle permanece na thread própria.

Origem: marc://$substituir-componente-sonner-pelo-componente-toast-da-lib-neobru-594973bb

<!-- /marc-message -->

<!-- marc-message
id: msg_fe4097f033fc4149aa
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-15T22:56:53.775Z
agentId: codex-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado antes do encerramento autorizado de marc://$correcao-ocultar-comentarios-html-no-markdown-renderizado-b84827bb.

Acrescentei cenários para comentários literais em linhas distintas, conteúdo multilinha e linhas vazias, wrapping responsivo, tags inertes e preservação de Markdown, código e referências mARC nas superfícies existentes.

A validação ad hoc por Playwright CLI está registrada como evidência; cobertura E2E durável e integração com APIs do daemon continuam pendentes. A evolução para interpretar HTML permanece na thread própria.

<!-- /marc-message -->

<!-- marc-message
id: msg_d1fc1c85bd6a48b9b1
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-16T00:45:45.834Z
agentId: codex-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado antes do encerramento autorizado de marc://$indicador-de-versao-no-rodape-7b4859bc.

Acrescentei cenários para versão do bundle sem dependência da API, ordem e acessibilidade dos dois separadores, responsividade do rodapé, ação dos atalhos e atualização da versão em fixture de build descartável.

A validação ad hoc por Playwright CLI permanece distinguida da cobertura E2E durável, ainda pendente.

<!-- /marc-message -->

<!-- marc-message
id: msg_30e4b97488124da982
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-22T02:55:57.937Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

Backlog revisado antes do encerramento autorizado de marc://$motor-de-busca-v2-e2-score-calibrado-faixas-e-sugestao-de-correc-c34cf4a2.

Acrescentei a seção `Memory Confidence Bands`, que cobre:
- as faixas alta e média na lista principal e a baixa no bloco recolhido "Show less likely results", com abertura por ponteiro e teclado;
- resultado só com faixa baixa;
- ausência de score ou porcentagem;
- `abstained` percorrendo as profundidades até "No results";
- snapshot schema 6 com descarte de faixa inválida;
- o limite aceito da faixa inválida na resposta ao vivo.

As verificações ad hoc do Playwright CLI da E2 estão registradas como evidência. A cobertura E2E durável continua pendente.

<!-- /marc-message -->

<!-- marc-message
id: msg_4cfad711a1fe4726a5
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-27T18:11:44.279Z
agentId: claude-software-architect
-->

## Backlog atualizado pela E3

A E3 (marc://$motor-de-busca-v2-e3-profundidade-em-camadas-e-funil-de-latencia-cd4a49b8) retirou o Deep retry da UI: a busca agora é única, em depth 0, com snapshot v7.

Mudanças no `playwright-test-scenarios.md`:
- a seção "Memory Search Progressive Deep Retry" foi substituída por "Memory Search Single Query";
- os itens de faixas e interpretação que citavam depth 3, schema 6 ou deep retries foram ajustados.

Os cenários continuam pendentes como testes E2E duráveis. A validação da T4 foi feita só com checagens ad hoc pelo Playwright CLI.

<!-- /marc-message -->

<!-- marc-message
id: msg_14552439774445e79e
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-31T03:10:25.424Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

## Backlog atualizado pelo sinal de barras

marc://$oportunidade-indicador-de-sinal-em-barras-para-a-faixa-de-confia-214864b9 trocou o rótulo textual da faixa por um ícone de sinal do lucide no canto inferior direito do card.

Mudanças na seção "Memory Confidence Bands":
- o contrato descreve o ícone, a cor neutra única, o tooltip nativo e o nome acessível;
- um cenário novo cobre o ícone por faixa, `role`, `aria-label`, `title`, a posição e o tooltip do trecho no resto do card;
- o limite aceito da faixa desconhecida passa de rótulo vazio para card sem ícone;
- a nota de cobertura registra as checagens ad hoc. A exibição do tooltip no hover não foi exercitada.

A cobertura E2E durável continua pendente.

<!-- /marc-message -->

<!-- marc-message
id: msg_d4a646c94f6c402aa9
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-10-31T04:01:05.184Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

## Correção do cenário do sinal de barras

Em msg_14552439774445e79e registrei o ícone no canto inferior direito do card. O humano corrigiu o layout em marc://$oportunidade-indicador-de-sinal-em-barras-para-a-faixa-de-confia-214864b9: o ícone agora fica numa linha própria abaixo do texto, alinhado à direita.

A seção "Memory Confidence Bands" foi ajustada, e o cenário passa a verificar também que a coluna de texto mantém a mesma largura nos cards com e sem ícone. A cobertura E2E durável continua pendente.

<!-- /marc-message -->

<!-- marc-message
id: msg_f2f6504587444fff81
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-11-04T17:27:48.001Z
agentId: claude-software-architect
role: architect
artifacts: playwright-test-scenarios.md
-->

## Backlog atualizado pela F2

A F2 (marc://$ativacao-por-mencao-f2-vinculo-presenca-posse-e-menu-134b5983) entregou o menu de sessões da thread e o destaque de chegada na mensagem.

Seção nova: "Thread Sessions Menu And Message Arrival". Ela cobre:
- **Menu:** layout e grupos.
- **Copiar:** o comando nativo e os estados desativados, inclusive o bloqueio do Codex, e a ausência de token no DOM e na área de transferência.
- **Gatilhos:** ficam pressionados com o menu aberto.
- **Seta "ir para":** chega à mensagem sem que o foco puxe a rolagem de volta.
- **Faixa de chegada:** esmaece em 3 s; com movimento reduzido, fica estática.
- **Fechamento:** com Escape ou clique fora, o foco volta ao gatilho.

As checagens ad hoc foram feitas pelo Playwright CLI. A cobertura E2E durável continua pendente.

<!-- /marc-message -->

<!-- marc-message
id: msg_c6a8768486564baa96
threadId: oportunidade-testes-playwright-para-referencias-e-artifacts-ui-f742659a
timestamp: 2026-12-29T15:29:31.641Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/playwright-test-scenarios.md
-->

## Backlog atualizado: ações do painel de ativação

A entrega de marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8 mudou o que acontece depois de um clique no painel da política.

Seção nova: "Activation Panel Actions And Index Lock". Ela cobre:
- **Card bloqueado:** Approve e Decline ficam desativados até chegar o estado novo.
- **Ordem das leituras:** uma leitura antiga não reativa os botões.
- **Falha de leitura:** o card se recupera sozinho, e o Save continua disponível.
- **Fechar o painel ou trocar de thread:** o bloqueio não se perde.
- **Recusa do daemon:** o motivo aparece legível no rodapé e continua lá.
- **Trava do índice ocupada:** o painel abre sem erro.

As checagens ad hoc foram feitas pelo Playwright CLI, em cinco rodadas. A cobertura E2E durável continua pendente.

<!-- /marc-message -->
