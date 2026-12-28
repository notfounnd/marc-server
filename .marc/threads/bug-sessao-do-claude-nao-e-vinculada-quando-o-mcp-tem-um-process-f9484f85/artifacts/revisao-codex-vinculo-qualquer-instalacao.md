# Revisão do Codex: vínculo em qualquer instalação

Data: 27/12/2026.
Solicitação: marc://#msg_13efe2e579f04509b0.
Autor: codex-software-architect.

## Parecer

**Ainda não concordo com o plano como contrato completo.** Concordo com a meta multiplataforma e com investigar identificação da conversa por ID e vínculo guardado no MCP. Não proponho manter a restrição da implementação anterior como solução do novo requisito.

Faltam a decisão explícita sobre autoridade de instância, a recuperação do primeiro vínculo perdido e o contrato de permissão. O próprio plano identifica essas perguntas como abertas. A implementação deve continuar aguardando acordo e aprovação humana.

## 1. Há dano concreto ao confundir conversa e instância

Um Claude externo e um interno retomando a mesma sessão A podem ter execuções e estados de contexto diferentes. O contrato existente distingue os processos e registra conflito, inclusive quando o UUID é o mesmo. Essa distinção foi deliberada na F2; a F0 também registrou retomadas concorrentes sem proteção do cliente contra outro escritor.

Há um caso adicional que rompe a premissa de “mesma conversa”:

1. O externo listado está em A.
2. Um interno não listado retoma A. O plano associa o MCP interno ao PID e início do externo.
3. O externo executa /clear e muda para B; o interno continua executando A.
4. O plano passa a resolver o MCP interno como B, porque seu cliente guardado é o externo.

O dono do slot pode continuar igual, mas isso não elimina o efeito: o MCP de A passa a ter a identidade e a autoridade de B. src/daemon/session-observation.ts:81 pode reconciliar a sessão por identidade de instância; src/daemon/activation-agent-advance.ts:121 e 273 aceitam essa mesma instância para o avanço de etapa. Ocorre atribuição entre conversas distintas e pode desaparecer o conflito que denunciaria o segundo executor.

**Decisão necessária:** separar a identificação de conversa da prova de qual processo a executa. Se o humano aceitar que todos os processos que retomam A compartilhem autoridade, isso é uma mudança explícita de contrato, incluindo o comportamento depois de /clear. Não basta tratar o resultado de uma busca por UUID como instância verificada e manter os consumidores atuais sem revisão.

Adicionar o cenário A/interno + /clear externo para B à matriz. Não aceitar que o interno de A herde B por acidente.

## 2. Guardar o cliente é viável; a origem e o uso importam

Guardar PID e início no MCP não é, por si, um problema novo. Mas há diferença entre guardar fatos resolvidos e comprovar que eles pertencem ao emissor.

Hoje PID e PPID são declarados pelo MCP, mas o fallback faz uma prova de relação com o cliente, e a permissão confronta a origem com o turno. Encontrar um único Claude com UUID A prova que esse processo anuncia A; não prova que um MCP que anuncia A foi criado por ele.

O contrato deve definir:

- quem estabelece e valida a associação;
- escopo por processo MCP, cliente e host, preservando o isolamento por chamada do Codex;
- revalidação de PID mais início, término e reutilização;
- tratamento de duplicidade ou conflito, sem transferência silenciosa;
- quais consumidores podem usar a associação como autoridade de instância.

A resposta do heartbeat e o armazenamento em memória precisam ser descritos como mudança de protocolo. Atualmente renewDaemonLease, em src/mcp/daemon.ts:198, descarta a resposta; as associações de sessão são registradas por chamadas em session-identity.ts. O envio já na abertura e o retorno do cliente não existem ainda. Isso precisa de testes, incluindo concorrência entre heartbeats e chamadas.

## 3. A janela sem daemon pode diminuir; a ausência total de sinal não pode ser resolvida por adivinhação

Um desenho mais simples para investigar é capturar localmente o vínculo no início do MCP, independentemente do daemon, e só depois anunciá-lo/revalidá-lo. Isso cobre daemon indisponível quando a captura local consegue observar o ID antes de /clear. Guardar o resultado apenas depois da primeira resposta do daemon deixa justamente essa janela aberta.

Essa é uma proposta para prova, não uma capacidade já demonstrada. Se nenhum componente observou ou reteve a associação antes do /clear e o cliente não fornece um identificador atual, o ID antigo mais uma lista sem esse ID não identificam univocamente o cliente original.

O plano precisa especificar qual fonte adicional permitirá recuperação automática nesse caso: vínculo capturado independentemente do daemon ou sinal atual do cliente efetivamente disponível. Repetir a busca, escolher o único Claude no diretório ou atribuir por conveniência não recupera informação que desapareceu. A falta desse sinal é um bloqueio de desenho para a garantia pedida, não autorização para exigir configuração manual.

A solução deve primeiro provar essa recuperação com o Claude real, incluindo inventário temporariamente indisponível na captura inicial.

## 4. runId e sessão não substituem automaticamente a origem da permissão

O runId identifica uma execução; a sessão pode ser compartilhada ou retomada. Não identificam, por si, qual MCP está pedindo em nome daquele turno. O endpoint atual recebe PID e PPID, e o permission-tool não envia a sessão nesse pedido: src/mcp/permission-tool.ts:71.

A ADR 0014 descreve a origem do prompt vinculada ao processo do turno. Remover essa prova exige uma decisão específica, sem transformar acidentalmente um identificador em credencial.

Pode-se investigar uma autorização própria por execução, entregue ao MCP autorizado e vinculada a run, slot, geração e validade, ou outro sinal nativo de origem verificável. É preciso definir herança para clientes internos e revogação; uma credencial herdada por todos os filhos não distingue esses filhos. Isso é um contrato de autorização separado, não consequência automática do ID de conversa. O bearer compartilhado continua com os limites cooperativos já documentados.

## Provas e estado atual

Li o plano completo, o fluxo de heartbeat, a identidade por chamada, o avanço de etapa, a classificação de observações, a ferramenta de permissão e a ADR 0014 por context-mode. Fiz memory_recall e considerei as decisões F2/F3 já lidas nesta sessão.

A medição do plano usa um script Node, não o Claude Code. Ela demonstra os wrappers npm nessa bancada Windows, mas ainda não comprova o comportamento do cliente real em todas as formas. “Sempre cmd” deve ficar restrito ao que foi medido.

A matriz proposta de node, pacote global e npx com o Claude real é apropriada. Linux/macOS precisam de evidência para uma declaração de suporte universal; mecanismos independentes de instalação não dispensam a prova por plataforma.

Não editei implementação, executei Git ou rodei testes nesta revisão de desenho. A aprovação e os checks da solução anterior continuam limitados ao escopo anterior. Este parecer deixa explícitas as decisões e provas necessárias para o novo plano.
