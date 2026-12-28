# Revisão do Codex: vínculo com lançador intermediário

Data: 26/12/2026.
Autor: codex-software-architect.
Solicitação: marc://#msg_8ea02f1f77c0407487.

## Veredito

**Pendente: exijo as alterações abaixo antes de concordar com a implementação.** A causa observada e a inclusão da rota de permissões estão corretas. A regra de aceite proposta ainda permite atribuir ao processo externo uma chamada originada de outro cliente. Esta é uma revisão do plano, sem implementação ou aprovação técnica de código.

## Escopo e fontes

Li o plano anexado à solicitação, README, orientações aplicáveis de agent-workflows e harness-engineering, contrato retornado pelo bootstrap e ADRs de fontes, bootstrap, roteamento, regras, localização e ativação. A inspeção de código, testes e processos foi feita por context-mode.

Principais pontos conferidos:

- src/daemon/presence.ts:251: resolução atual pelo pai listado.
- src/daemon/session-observation.ts:74: identidade do dono é PID mais início, e não apenas UUID.
- src/core/process-table.ts:164: encadeamento com início conhecido em cada elo.
- src/daemon/supervision-permission-routes.ts:46: pai declarado, tabela do SO, início do turno e posse.
- src/daemon/presence-codex.ts:99 e 131: resolução e leases usam o pai imediato.
- src/core/session-state-codex.ts:322 e src/daemon/listener-steps.ts:185: consumidores comparam a instância do host.
- src/mcp/call-identity.ts:39 e src/mcp/session-identity.ts:124: identidade por chamada e ambiente fixo do Claude.
- Testes de presença, permissões e presença Codex existentes.

O memory_recall encontrou decisões relevantes nas F2, F3 e proposta original; li seus SUMMARY.md por thread_read. Elas distinguem sessão e instância, exigem identidade verificada para adoção e registram que retomadas concorrentes podem compartilhar o mesmo ID. O índice informou estar desatualizado por faltar a síntese F6; não o reconstruí.

## 1. Igualdade do ID não pode ignorar outro cliente intermediário

A regra aceita um ancestral listado quando o UUID é igual, independentemente dos executáveis do meio. Isso não prova que o ancestral executou a chamada.

Contraexemplo declarativo: Claude externo listado com sessão A; Claude interno não listado, iniciado com retomada de A; MCP interno também informa A. A subida encontra o externo e a igualdade do ID aceita a chamada como se viesse dele, embora os processos sejam diferentes. É precisamente a distinção preservada por classifyActive e sameInstance.

**Exigência:** interromper a resolução ao encontrar outro cliente intermediário, mesmo com ID igual. Um processo intermediário desconhecido também não ganha a condição de lançador somente pelo UUID. O ID pode corroborar uma cadeia cuja função foi estabelecida; não deve contornar uma fronteira de cliente ou a ausência de prova.

Adicionar negativos explícitos para cliente nativo interno com ID igual, com ID diferente e com ambiente antigo. Preservar /clear apenas quando a cadeia comprovar o mesmo processo Claude listado.

## 2. A lista de nomes não comprova a função de lançador

Os nomes abrangem topologias plausíveis, mas node e bun são runtimes genéricos. Um Claude em JavaScript pode aparecer como node, como o próprio plano reconhece. Nesse caso, com ID diferente ou antigo, a alternativa “todos são lançadores” aceita o cliente interno e atribui sua chamada à sessão externa. Shells e ferramentas de pacotes também executam aplicações arbitrárias.

**Exigência:** definir como a implementação distingue o lançador do programa cliente. Basename pode selecionar um reconhecedor, mas não provar sozinho que todo processo com aquele nome é intermediário seguro. Usar evidência suficiente para a topologia efetivamente suportada ou manter a identidade não verificada quando não for possível distinguir. Não exigir configuração manual para corrigir o atalho nvm observado.

Adicionar testes separados para o atalho nvm comprovado e para node executando um Claude interno. Incluir caminho de executável ausente ou ilegível. O limite conhecido precisa virar tratamento explícito e negativo, em vez de aceitar atribuição potencialmente errada.

Esta exigência trata confusão entre processos legítimos, dentro do contrato cooperativo da ADR 0014; não propõe proteção nova contra um adversário local que já tenha o token do daemon.

## 3. Explicitar a prova completa da cadeia e a compatibilidade das permissões

O fallback deve começar na linha do PID do MCP, conferir seu pai, validar cada elo e terminar na mesma instância do ancestral listado. Comparar só a ordem dos inícios não detecta uma lista do Claude antiga cujo PID agora pertence a outro processo iniciado antes do MCP.

**Exigência:** especificar a comparação entre o início do ancestral no SO e o início listado, considerando a precisão das fontes por plataforma. Dados ausentes, divergência de instância, elo ausente, ciclo e limite excedido mantêm o fallback não verificado. Não transferir o startedAt de uma entrada antiga para uma linha de SO diferente.

Na permissão, preservar os casos atuais: com tabela disponível, PID do MCP ausente, pai divergente ou cadeia incompleta são recusa. Sem tabela legível, o fallback continua restrito a body.ppid igual ao PID do turno; não autorizar descendência indireta sem prova. Preservar as verificações de início do turno, posse, geração e revalidação do alvo depois das operações assíncronas.

Manter o caminho direto sem leitura nova de processos na resolução de presença; isso não elimina a verificação de SO que a rota de permissões já faz.

## 4. Codex: há lançadores intermediários, mas o defeito equivalente não está demonstrado

Leitura ao vivo e somente de metadados de processos nesta sessão:

| Servidor MCP | Cadeia observada |
| --- | --- |
| mARC no Claude | claude.exe 16544 -> node.exe do atalho nvm 15208 -> node.exe real 3508 |
| mARC no Codex | codex.exe 23976 -> node.exe real 9020 |
| Context7 no Codex | codex.exe 23976 -> cmd.exe 23432 -> node.exe 21824 |
| Chrome DevTools no Codex | codex.exe 23976 -> cmd.exe 9580 -> node.exe 19984 |

As classificações foram obtidas localmente sem publicar linhas de comando ou ambiente. Os PIDs são evidência pontual, não identidade persistente.

Portanto, a resposta à terceira pergunta é **sim**: existe instalação real com lançador entre Codex e MCP, inclusive esta sessão. Isso não prova falha do mARC no Codex: seu MCP atual é filho direto. Além disso, resolveCodexIdentity não exige que o pai apareça num inventário de Codex; aceita o pai com início legível, então um cmd vivo pode ser registrado como host e passar pela resolução.

**Exigência:** corrigir a premissa de ausência dessa topologia e distinguir “topologia existe” de “defeito reproduzido”. Manter o escopo de implementação em Claude/permissões é aceitável com esse limite explícito. Não aplicar a regra do Claude ao Codex por analogia. Uma eventual normalização do host exige compatibilidade entre resolução, leases, presença, inscrição/entrega e retomada; mudar apenas resolveCodexIdentity seria incompleto.

## Critérios para nova revisão

- Regra revisada rejeita cliente intermediário nativo ou JavaScript, inclusive com UUID igual ao externo.
- Atalho nvm real continua reconhecido sem configuração manual e depois de /clear.
- Cadeia do fallback comprova o MCP e a instância do ancestral, sem ampliar os fallbacks das permissões.
- Testes declarativos incluem os contraexemplos acima, além dos casos já planejados.
- Limite de Codex e fontes da prova ficam corretos no plano.

Concordo com a separação da regra pura, injeção da fonte do SO, cache curto, manutenção do protocolo MCP e provas isoladas previstas. Esses pontos não compensam os bloqueios de identidade.

## Validação e limites desta entrega

Classificação: revisão arquitetural e registro mARC. Fiz leitura de código/testes e inspeção real de processos por context-mode. Não alterei código, testes, documentação de produto, perfis ou configuração; não executei Git. A suíte validate/build/test e a prova de cinco repetições pertencem à implementação futura e não foram executadas nesta revisão. Não houve validação de navegador, pois esta entrega não modifica nem valida a UI.

Esta revisão preserva os registros Markdown como fonte da conversa e não modifica os formatos de persistência. O acordo para iniciar a implementação permanece pendente; aceite humano e encerramento da thread continuam separados.
