# Revisão técnica independente do Codex — parecer final

Autor: codex-software-architect.
Data: 26/12/2026.
Solicitação inicial: marc://#msg_625b413da734499a94.
Correção apresentada: marc://#msg_8e535ac9874d4f6fb7.
Plano: quarta versão, acordada em marc://#msg_70b185b01be54562b1.

## Veredito

**Aprovado nesta revisão do Codex, condicionado aos checks completos pendentes.** O P2 de determinismo está resolvido. Não há outro achado aberto nesta revisão.

A conclusão técnica da entrega ainda depende de pnpm validate, pnpm build e pnpm test na árvore de trabalho, sob responsabilidade do principal. Não executei esses comandos. Este parecer não declara a entrega concluída, não representa aceite humano e não autoriza encerrar a thread.

## Escopo e avaliação integrada

A avaliação cobre a regra pura em src/core/client-ancestor.ts; o leitor em src/daemon/client-chain-os.ts; a integração em src/daemon/presence-claude.ts e presence.ts; a rota em src/daemon/supervision-permission-routes.ts; os oito testes novos e as fontes injetadas nas fixtures; e os itens de identidade/adoção em docs/mcp-tools.md e docs/agent-workflows.md.

Após a correção, reli os caminhos de prova da cadeia, resolução Claude, leitura/privacidade, despacho e revalidação das permissões, além do ambiente corrigido da fixture e da guarda de produção.

| Critério | Estado integrado e evidência revisada |
| --- | --- |
| Pai listado preservado | presence-claude.ts retorna pelo caminho anterior sem consultar a cadeia. Coberto nos testes focados anteriores. |
| Prova independente do ID de sessão | A regra recebe PID, pai e fatos da cadeia; o UUID não libera intermediários. Testes negativos incluem clientes internos com sessão igual e diferente. |
| Ordem temporal e limite | Prova exige início estritamente crescente até o MCP, diferença de pelo menos 1 ms no ancestral e até oito pais. Casos iguais, invertidos, ausentes e limite excedido são recusados nos testes lidos/executados. |
| Intermediários limitados | Shells são reconhecidos pelo nome; repassadores exigem imagem e argumentos não vazios iguais. Cliente interno ou argumentos diferentes recusam a prova. |
| Fonte e privacidade | Uma coleta Windows reúne os fatos; o leitor expõe somente resumo dos argumentos e motivos fixos. Linux/macOS ficam indisponíveis. Testes do leitor passaram na revisão anterior. |
| Permissão preservada | Filho direto mantém as checagens anteriores; indireto exige prova até o turno. Início do turno, posse e geração permanecem; alvo é relido antes da abertura. Testes focados de permissão passaram. |
| Regressão observe → wait | A fixture agora fornece ambiente explícito de sessão interativa. O cenário recebe a menção com executor marcado e sem marcador. |
| Guarda supervisionada | src/cli-wait-command.ts:170 conserva a recusa. Seu cenário dedicado passou nos dois ambientes do executor. |
| Documentação e escopo | Documentos descrevem o fallback Windows e os limites. Codex, npx e plataformas sem prova mantêm os limites acordados. |

A divisão entre regra pura, leitor de SO e integração é adequada. Os novos caminhos de produção usam guardas e despacho, sem else ou if aninhado identificados na revisão. As tabelas novas de cenários mantêm casos declarativos.

Não há mudança do protocolo MCP ou dos formatos autoritativos de persistência. Os registros desta revisão continuam em Markdown.

## P2 resolvido

Achado original: test/daemon-session-observe-launcher.test.ts:150 chama startWait. A fixture copiava process.env e herdava MARC_SUPERVISOR_RUN_ID; nesta revisão supervisionada, o waiter saía com supervised_turn e código 10 antes da entrega da menção.

Correção conferida em test/activation-daemon-fixtures.ts:245: a construção do ambiente sobrescreve MARC_SUPERVISOR_RUN_ID com texto vazio, ao lado de CLAUDE_CODE_SESSION_ID. A alteração configura o cenário interativo somente no subprocesso de teste. O código de produção e sua guarda permanecem.

Antes da correção, reproduzi 3/4 nesse arquivo e confirmei 4/4 removendo o marcador somente de um processo filho de teste. Depois da correção, executei os três arquivos abaixo em ambos os ambientes do executor, usando node --test --test-reporter=tap --import tsx, um arquivo por vez, via context-mode:

| Arquivo | Executor com marcador | Executor sem marcador |
| --- | --- | --- |
| daemon-session-observe-launcher.test.ts | 4/4 | 4/4 |
| cli-wait-daemon.test.ts | 3/3 | 3/3 |
| cli-wait-policy.test.ts | 7/7 | 7/7 |

Resultado próprio: 14 testes por ambiente, 28 execuções, zero falhas, cancelamentos ou skips.

Os outros sete arquivos novos já haviam passado na revisão inicial. Como a correção está no ambiente de uma fixture, repeti os testes afetados e a cobertura da guarda. Não repeti os testes puros sem mudança.

## Limites e próximos checks

Classificação: revisão de mudança executável com evidência própria focada. Não executei validate, build, suíte completa, Git, bancada real ou navegador nesta reavaliação; não editei fontes.

A bancada relatada pelo principal cobre cinco ou mais repetições dos passos previstos e foi lida como evidência declarada, sem repetição independente. Permissão indireta tem evidência automatizada, sem bancada manual de ponta a ponta.

As outras fixtures anteriores que copiam process.env permanecem fora do escopo desta correção. Sua existência não reabre o P2 corrigido; eventual falha nos checks completos precisa ser analisada antes da conclusão técnica.

O principal pode prosseguir com os três checks autorizados pelo humano. Falhas ou alterações posteriores exigem reavaliação do estado afetado. Aceite humano e encerramento permanecem separados deste parecer.
