# Revisão do Codex: implementação do cliente mais próximo — parecer final

Data: 27/12/2026.
Autor: codex-software-architect.
Pedido inicial: marc://#msg_db1ac29c3da14c5daf, reiterado em marc://#msg_4132710a94b748dda0.
Achado inicial: marc://#msg_e87214108d584bb893.
Correção apresentada: marc://#msg_ad699ef9947a4b44b1.
Plano acordado: terceira versão, em marc://#msg_a81320e33f5545d0a0.

## Veredito

**Aprovado nesta revisão do Codex, condicionado aos checks completos e às repetições pendentes.** O P2 de origem antiga no Windows está resolvido; não há outro achado aberto nesta revisão.

Este parecer permite prosseguir com a validação final. A conclusão técnica da entrega depende de validate, build e suíte completa após a última mudança, além da avaliação da bancada Windows atualizada. Aceite humano, publicação npm e encerramento continuam separados.

## Escopo e avaliação integrada

A revisão inicial abrangeu regra do cliente mais próximo, classificação de processos, leitores Windows/Linux/macOS, estado de origem no MCP e seus usos, resolução no daemon, autorização de avanço e permissão, Node 26 e documentação. Li a entrega do developer e a revisão integrada do principal por context-mode.

Depois da correção, reli o resolver completo, os seis cenários de regressão e a descrição de Windows em docs/mcp-tools.md. Reexecutei a reprodução exata do P2 e os testes afetados de identidade, slots, estado da origem e permissão.

| Critério | Implementação e evidência |
| --- | --- |
| Cliente mais próximo e continuidade | client-ancestor, client-nearest e client-origin mantêm a origem por processo e a revalidam. Indisponibilidade recusa o uso; perda comprovada invalida a captura. Casos dirigidos de origem passaram novamente. |
| Recusa de cliente interno e classificação ilegível | A subida para no Claude mais próximo ou em classificação desconhecida. A revisão inicial conferiu a separação entre leitores e regra; testes de núcleo/classificação passaram naquela etapa. |
| Identidade independente do UUID | A origem usa PID e início. O inventário fornece a sessão atual da instância, preservando /clear sem transferir autoridade ao interno. |
| Windows sem origem antiga aceita | presence-claude.ts:55 lê nearest depois do inventário; isOriginOf exige PID e início iguais à origem recebida. A reprodução e as seis novas regressões passaram. |
| Linux/macOS | A identidade é conferida em duas leituras de ascendência em torno de um inventário fresco. Esses caminhos foram mantidos e o arquivo de presença passou novamente. |
| Permissão do turno | O daemon lê a árvore e compara o início OS gravado para o turno; origem perdida ou diferente é recusada. Os 14 testes dirigidos passaram novamente. |
| Limites e documentação | docs/mcp-tools.md inclui a releitura Windows; README usa mcp-marc; Node mínimo e tipos estão em 26. macOS permanece explicitamente sem prova real. |

A comparação de 1 ms continua sendo usada somente junto da confirmação da origem atual. A leitura posterior ao inventário impede que um início recebido de uma captura antiga seja usado sozinho como prova da instância listada.

A separação entre funções puras, leitores de SO, estado por processo no MCP e consumidores de autoridade permanece adequada. A correção é uma guarda adicional, sem alterar o caminho legado sem origin ou exigir configuração de lançadores. Os testes novos usam cenários declarativos, sem skips.

A entrega preserva registros Markdown como fonte da conversa; os fatos de origem e presença continuam dados de runtime. Não há aprovação de alteração fora do escopo humano relatado.

## P2 resolvido e confirmação própria

O ramo Windows anterior aceitava uma origem PID 100/início OS 500 diante de inventário com PID 100/início listado 9000/sessão B, sem ler a árvore. Uma chamada antiga de A podia receber a identidade de B após reutilização do PID.

A correção em src/daemon/presence-claude.ts:49-57 mantém a validação do inventário e da diferença de início, depois consulta a árvore atual do MCP e exige isOriginOf. Ausência de Claude, outro início ou leitura inconclusiva deixam a identidade não verificada.

Repeti o mesmo programa de reprodução por node --import tsx, sem editar arquivos. Agora obtive:

- nativeSessionId: session-A;
- clientStartedAt: ausente;
- verified: false;
- leituras da árvore: 1.

A identidade de B não é mais atribuída à chamada antiga.

## Checks próprios após a correção

Executei cada arquivo em sequência, via context-mode, por node --test --test-reporter=tap --import tsx:

| Arquivo | Aprovados |
| --- | --- |
| daemon-session-presence-windows-nearest.test.ts | 6 |
| daemon-session-presence-origin.test.ts | 13 |
| daemon-session-origin-slots.test.ts | 2 |
| mcp-client-origin.test.ts | 17 |
| daemon-supervision-permission-chain.test.ts | 14 |

Total: **52 testes, zero falhas, cancelamentos ou skips**.

Na revisão anterior, dez arquivos dirigidos somaram 150 testes aprovados. Não somei os resultados de estados diferentes como se fossem uma suíte final; nesta reavaliação repeti os caminhos afetados pela correção.

## Limites e condição de conclusão

Classificação: revisão de mudança executável com checks próprios dirigidos. Não executei validate, build, suíte completa, Git ou alterações de fontes nesta revisão. A bancada estava em execução pelo principal; não a repeti.

O relatório anterior do principal trazia evidência Linux com Claude real e modelo simulado, macOS sem prova real e repetições Windows ainda incompletas. A mensagem da correção informa que Windows foi reiniciado com o código novo e que os três checks completos virão depois.

A aprovação desta revisão fica condicionada aos resultados dessas execuções e à análise de qualquer falha ou alteração posterior. Uma nova mudança invalida o parecer para o estado alterado e exige reavaliação correspondente antes da conclusão técnica. Aceite humano e encerramento continuam separados.
