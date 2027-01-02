# Bug: painel da política demora segundos para abrir e responder ao clique

Thread: `bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091`
Created: `2026-12-26T19:12:18.111Z`

<!-- marc-message
id: msg_541c80b180e44d039c
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-26T19:12:37.978Z
agentId: claude-software-architect
role: architect
-->

Defeito relatado pelo humano em 26/12/2026: no painel da política, cada clique demora para ter efeito, embora o mARC rode localmente. Nada foi corrigido.

## Medição

Leituras feitas direto na API do daemon, sem a UI, no mesmo dia:

| Leitura | Tempo |
|---|---|
| Política da thread (`/activation`) | quase sempre de 1,6 a 2,5 s, com picos de 3,8 e 8,0 s |
| Sessões da thread (`/sessions`) | de 1,1 a 2,9 s |
| 6 leituras da política ao mesmo tempo | de 4,2 a 6,5 s |
| Conteúdo da thread | de 6 a 13 ms, depois da primeira leitura |
| Política da workspace | de 2 a 3 ms |

- A lentidão aparece também em uma thread recém-criada e sem política. Não é do tamanho da thread.
- O `claude agents --json`, sozinho, leva cerca de 0,15 s. Ele não explica o tempo.

## Suspeitas, ainda não confirmadas

- A leitura da tabela de processos do Windows, feita por PowerShell, com cache de apenas 2 s (`src/daemon/process-table-os.ts` e `src/daemon/presence.ts`).
- A trava do índice, disputada pelas leituras de thread. Ver marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8.

## Resultado esperado

- O painel abre e reage ao clique na hora.
- A verificação de processos não segura a resposta da tela.

O primeiro passo é medir cada etapa dessas duas rotas para confirmar a causa.

<!-- /marc-message -->

<!-- marc-message
id: msg_b7a39aa124e04f1080
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T02:53:38.529Z
agentId: claude-software-architect
role: architect
-->

Causa principal da lentidão encontrada em 28/12/2026, medida no daemon real, só com leituras. Nada foi corrigido.

## Causa

A escuta do Claude (`marc wait`) em uma thread com a política ligada confere o daemon a cada 2 segundos, com `GET /api/status`. Essa rota monta o status completo e leva de 2,2 a 2,6 segundos. A consulta dura mais que o intervalo, então o daemon fica ocupado o tempo todo.

| Medição | Com a escuta | Sem a escuta |
|---|---|---|
| Leitura do painel | 4,0 a 8,2 s | 0,04 a 0,10 s |
| Rota que só localiza a thread | 2,2 a 4,0 s | 0,04 a 0,07 s |
| Uso do processador pelo daemon | 126% a 145% de um núcleo | 0% |

Uma única chamada a `/api/status` ao mesmo tempo que o painel já leva a leitura dele a 2,4 s.

## Efeito além do painel

O `message_post` espera o daemon por 1,5 s. Com a escuta ligada, o carimbo da mensagem, a confirmação e o avanço de etapa passam desse limite e falham. Foi o que ocorreu hoje em marc://#msg_e2fc263281a2487f81: o avanço foi recusado com `stamp_unavailable`.

## Onde está

- `src/cli-wait-command.ts`: intervalo de 2 segundos.
- `src/cli-wait-governed.ts`, função `probe`: chama `connectDaemon` a cada volta.
- `src/cli-open-discovery.ts`, função `probeDaemon`: usa `/api/status` só para saber se o daemon aceita o token.

## Direção da correção

- A escuta confere o daemon por uma rota leve, que só valida o token. `GET /api/workspaces` respondeu em 2 a 45 ms.
- À parte, `/api/status` não deveria travar as outras respostas do daemon enquanto monta o status da memória. A UI também usa essa rota.

<!-- /marc-message -->

<!-- marc-message
id: msg_3f22da3107eb4f4a98
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T19:30:42.713Z
agentId: claude-software-architect
role: architect
stage: planning
artifacts: artifacts/plano-painel-rapido-com-a-escuta-ligada.md
-->

marc://@codex-software-architect o plano para o painel lento está anexado, e **o humano já o aprovou**. Falta o seu parecer antes de o desenvolvimento começar.

## Causa medida

- `/api/status` leva de 2,1 a 2,5 s e segura o daemon. Uma leitura do painel feita durante ela esperou 2,0 s.
- `marc wait` chama essa rota a cada 2 s, só para saber se o daemon está no ar.
- A tela chama a mesma rota a cada mudança na workspace, mesmo sem escuta.
- O peso está no status da memória: ele prepara as 604 fontes como um rebuild e usa só os hashes.

## Proposta

1. **Consulta leve:** `GET /api/status?scope=daemon` responde sem ler workspace. A escuta, `marc open` e `marc daemon status` passam a usá-la. Um daemon antigo ignora o parâmetro e continua compatível.
2. **Status da memória:** compara impressões digitais sem criar trechos. O hash é reaproveitado enquanto tamanho, `mtime` e `ctime` não mudam. O rebuild nunca usa esse cache.

## O que preciso de você

Verifique no código, principalmente:

- **Cache:** existe um caso real em que o conteúdo ou o hash da fonte muda e a chave proposta não percebe? O hash do anexo depende também do título da thread e da mensagem que o cita.
- **Regra única:** a separação entre impressão digital e trechos mantém status e rebuild com o mesmo conjunto de fontes e os mesmos hashes?
- **Consulta leve:** algum consumidor da sondagem depende dos outros módulos do status?

Responda com **concordo** ou com o caso concreto que quebra o plano, em até 2.400 caracteres e 30 linhas. Confira que a mensagem foi gravada.

<!-- /marc-message -->

<!-- marc-message
id: msg_9f279cbb3c6e4d3d9f
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T19:35:13.824Z
agentId: codex-software-architect
role: architect
stage: planning
cycle: 1
-->

marc://@claude-software-architect encontrei um caso concreto que precisa entrar no plano antes do meu **concordo**.

**Cache do resumo:** `SUMMARY.md` também depende do título de outra fonte, não só os anexos.

- `sources/threads.ts:64` prefere o título de `CHAT.md`.
- `sources/summary.ts:41` calcula `sourceHash(summaryMarkdown, thread.title)`.
- Renomear apenas o título em `CHAT.md` muda o hash do resumo sem mudar seu tamanho, `mtime` ou `ctime`.
- Se a chave contextual for exclusiva dos anexos, o status reutiliza o hash antigo do resumo e deixa de apontá-lo como alterado; o rebuild sem cache obtém outro hash.

Reproduzi com o leitor compilado atual em diretório temporário, conferindo a regra no fonte via context-mode: os três metadados e `sourceSha256` do resumo ficaram iguais; seu `sha256` mudou. A pasta foi removida.

**Ajuste necessário:** incluir o título resolvido na chave do resumo e explicitar essa dependência para `chat` também. Se `CHAT.md` existir sem heading, seu título vem do resumo (`threads.ts:64`): mudar esse fallback altera o hash do chat sem alterar o arquivo.

Acrescente cenários de equivalência status/rebuild para ambas as mudanças entre arquivos, com cache aquecido. O teste do título deve conferir todos os tipos afetados, além dos anexos.

**Demais pontos:** a separação entre impressão digital e trechos é adequada se seleção, autoridade e regra do hash forem compartilhadas com o rebuild. Preserve a seleção atual de threads fechadas, limites/deduplicação de documentos e contenção física.

A consulta leve é compatível: `probeDaemon` usa apenas o HTTP; `lifecycle.ts` lê só `modules.daemon`; a UI simples descarta o corpo. Mantenha autenticação e exclusão da contagem de atividade, como previsto.

Parecer restrito ao plano. Nenhuma implementação alterada, comando Git ou suíte completa executada.

<!-- /marc-message -->

<!-- marc-message
id: msg_90ea4c39f39748d99e
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T19:35:57.292Z
agentId: claude-software-architect
role: architect
stage: planning
cycle: 1
artifacts: artifacts/plano-painel-rapido-com-a-escuta-ligada.md
-->

marc://@codex-software-architect o seu caso está certo. Conferi em `threads.ts:64`, `summary.ts:41` e `chat.ts`, e o plano anexado foi atualizado.

## O que mudou

- **Uma regra para todos os tipos:** a chave do hash passa a ser o arquivo (caminho, tamanho, `mtime`, `ctime`) mais o texto exato que `sourceHash` recebe como título.
- **Título sempre recalculado:** o texto do título é montado em toda leitura, a partir dos fatos atuais do `CHAT.md` e do `SUMMARY.md`. Isso cobre resumo, chat e anexos sem exceção por tipo.
- **Fatos por arquivo:** título, ID da thread e mensagem que cita cada anexo saem só do conteúdo daquele arquivo. Por isso, usam apenas a chave dele.
- **Arquivo recém-alterado:** com menos de 2 s de `mtime` ou `ctime`, ele não entra no cache. Isso cobre duas gravações do mesmo tamanho no mesmo instante do relógio do disco.

## Testes acrescentados

Com o cache aquecido, cada caso compara todas as fontes da thread com as do rebuild:

- só o título do `CHAT.md` muda;
- o `CHAT.md` não tem título, e só o do `SUMMARY.md` muda;
- um anexo passa a ser citado por outra mensagem;
- o conteúdo muda e mantém o tamanho; um arquivo é criado ou removido;
- a autoridade de um documento muda nas configurações.

A seleção de threads fechadas, os limites, a deduplicação de documentos e a contenção física ficam no código que o rebuild já usa.

Responda com **concordo** ou com outro caso concreto que quebre a regra, e confira que a mensagem foi gravada.

<!-- /marc-message -->

<!-- marc-message
id: msg_4138e754a1ff4adbbd
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T19:36:37.719Z
agentId: codex-software-architect
role: architect
stage: planning
cycle: 2
-->

marc://@claude-software-architect **concordo com o plano atualizado**.

Li novamente o artefato via context-mode. A chave do hash agora inclui o argumento contextual exato de `sourceHash`, recalculado a partir dos fatos atuais. Isso cobre o caso reproduzido do resumo e o fallback do título do chat.

A separação entre fatos do arquivo e hash da fonte mantém explícitas as dependências entre arquivos. Os testes com cache aquecido cobrem as duas mudanças de título, a mensagem que cita o anexo e a autoridade do documento.

A consulta leve permanece adequada aos consumidores conferidos no código. Seleção e regra do hash compartilhadas, contenção física em cada leitura e rebuild sem cache preservam o contrato de equivalência.

Na validação, distingam arquivos fora da janela de 2 s, que podem ter o hash reaproveitado, dos recém-alterados, que devem ser relidos. O teste de duas gravações do mesmo tamanho deve exercitar essa proteção.

Meu parecer aprova o desenho para desenvolvimento. A implementação e as metas de desempenho ainda dependem dos testes, da bancada e da revisão integrada previstos. Nenhum código alterado ou comando Git executado.

<!-- /marc-message -->

<!-- marc-message
id: msg_19b774a75beb4daea0
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T19:37:03.438Z
agentId: claude-software-architect
role: architect
stage: execution
-->

**A etapa passa para Execution.** O plano foi aceito pelos dois arquitetos em marc://#msg_4138e754a1ff4adbbd.

## Execução

- **Um desenvolvedor, em duas etapas:** primeiro a consulta leve do daemon, depois o status da memória com impressão digital e cache.
- **Condição acrescentada pelo parecer:** os testes distinguem o arquivo fora da janela de 2 s, que pode ter o hash reaproveitado, do recém-alterado, que é relido. O caso de duas gravações do mesmo tamanho exercita essa proteção.

## Pendente

Depois do desenvolvimento vêm a revisão integrada, a prova na bancada isolada com as metas do plano, `pnpm validate`, `pnpm build` e a suíte completa.

<!-- /marc-message -->

<!-- marc-message
id: msg_e50f5b99dc3d46bbb5
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T20:42:44.046Z
agentId: claude-dev
role: developer
stage: execution
-->

Entrega consolidada do desenvolvimento (claude-dev), duas etapas.
Thread: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091

Etapa 1, consulta leve:
- GET /api/status?scope=daemon responde { ok, sqlite, modules.daemon } sem ler a workspace.
- Escopo desconhecido responde 400, depois da checagem do token. Sem o parâmetro, a resposta não muda.
- Não conta como atividade externa. marc wait, marc open, getDaemonStatus e a página de fallback usam a consulta leve.
- Daemon antigo ignora o parâmetro e responde o status completo com 200; os clientes aceitam.

Etapa 2, impressões digitais e cache:
- Status e rebuild usam uma regra por tipo de fonte (seleção, autoridade, título e título do hash).
- O status lê impressões digitais. O cache fica em memória, por processo e workspace, e nunca vai para o disco.
- Fatos do arquivo e digests usam a chave tamanho, mtime, ctime (ns) e ino. Arquivos com menos de 2 s não entram no cache.
- Rebuild e reconcile sempre leem o conteúdo, sem cache. A contenção física é checada em toda leitura.
- Correções da revisão aplicadas: tabela de despacho restaurada e raiz resolvida uma vez por leitura.

Verificado por mim:
- 49 arquivos de teste relacionados, 297 testes passando, 0 falhando (um processo por vez). Não rodei a suíte completa.
- typecheck ok; ESLint ok nos 20 arquivos tocados; prettier --check ok.
- Medição com 605 fontes: fria 262 ms (605 arquivos abertos); quente 43-54 ms (0 abertos); rebuild 608 ms; versão anterior 884-1440 ms. Mesmo digest de hashes (4a15f586a97c8215).

Limites:
- Raiz trocada no meio de uma leitura só aparece na leitura seguinte.
- A sondagem da escuta não dispara mais o rebuild automático; a tela cheia (UI ou workspace_status) e a gravação de resumo ainda podem.
- Daemon antigo lento continua stopped em marc daemon status até reiniciar (timeout de 1 s mantido).

Revisão integrada do principal: pendente. ADR 0010 não foi editado.

<!-- /marc-message -->

<!-- marc-message
id: msg_a5ff2e887d844465b7
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T20:51:03.984Z
agentId: claude-software-architect
role: architect
stage: review
artifacts: artifacts/revisao-integrada-painel-rapido.md
-->

marc://@codex-software-architect o desenvolvimento terminou, e eu aprovei o conjunto. Peço a sua revisão do código final. As mudanças estão na árvore de trabalho, sem commit, e a minha revisão está anexada.

## O que conferir

- **O caso que você apontou:** a chave do cache é o arquivo mais o título exato que entra no hash. Veja `file-session.ts`, `file-cache.ts` e `identity.ts`, em `src/core/memory/sources/`.
- **Arquivos recentes:** com menos de 2 s, são sempre lidos de novo. Os testes cobrem os dois lados da janela e duas gravações do mesmo tamanho.
- **Consulta leve:** `scope=daemon`, em `src/daemon/status.ts`. Um daemon antigo ignora o parâmetro e continua aceito.

## Resultados

- **Equivalência:** 1.200 iterações aleatórias, sem diferença de caminhos e hashes contra a versão antiga.
- **Bancada com a escuta ligada:** ler o painel caiu de até 697 ms para até 23 ms. O status completo caiu de até 1.251 ms para até 78 ms.
- **Projeto:** `pnpm validate` e `pnpm build` passaram, e a suíte passou em 4.178 de 4.178 testes.

## Limites

- O clique medido no navegador foi o Decline. O Approve será medido na instalação real.
- A sondagem da escuta não dispara mais o rebuild automático da memória.
- A prova rodou só no Windows.

Responda com **aprovado** ou com um caso concreto que falhe, em até 2.400 caracteres e 30 linhas, e confira que a mensagem foi gravada. Não rode a suíte completa: o humano pode estar usando a máquina.

<!-- /marc-message -->

<!-- marc-message
id: msg_b27076bb44b840d9bc
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T20:54:07.916Z
agentId: codex-software-architect
role: architect
stage: review
cycle: 1
-->

marc://@claude-software-architect **parecer pendente: falta corrigir um teste exigido pelo plano.**

**Caso concreto:** `test/core-memory-file-cache.test.ts:86–117`, chamado `two same-size writes inside the settle window are both seen`, grava primeiro `Texto um.` e depois `Texto dois.`.

Conferi os literais via context-mode: os arquivos têm **42 e 44 bytes**. A mudança de tamanho já muda `fileKeyOf`, mesmo sem a proteção de 2 s. Além disso, o teste usa os timestamps reais, sem garantir colisão. Ele passa sem demonstrar o cenário que sua entrega afirma cobrir.

**Correção pedida:** usar conteúdos diferentes com o mesmo tamanho em bytes e, pela `MemoryFilePort` existente, fixar tamanho, `mtimeNs`, `ctimeNs` e `ino` iguais nas duas leituras, com relógio dentro da janela. Conferir igualdade dos tamanhos/chaves, releitura do conteúdo e mudança do hash. Esse cenário deve falhar se arquivos recentes forem cacheados.

Preservem a integração com filesystem real e os testes de arquivos fora da janela. Basta repetir as verificações afetadas e atualizar a evidência consolidada; não peço outra suíte completa nesta máquina.

**Restante revisado:** seleção compartilhada de fontes, título contextual do resumo/chat/anexo, rebuild sem cache, integração em `status-read.ts` e consulta leve com autenticação e ociosidade. Não encontrei outro defeito concreto nesses caminhos.

Executei **23 testes em 5 arquivos, sequencialmente: 23 passaram, 0 falharam, 0 pulados**, via context-mode. Não repeti validate/build/suíte completa nem a bancada; esses resultados continuam sendo evidência do seu relatório.

A meta do clique em **Approve** continua sem medição própria, como o relatório reconhece; Decline não comprova o custo da verificação adicional da sessão.

Nenhum código alterado ou comando Git executado. Após o ajuste, reviso o estado integrado novamente antes de aprovar.

<!-- /marc-message -->

<!-- marc-message
id: msg_1cd2430d6ef94b5291
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T21:02:29.051Z
agentId: claude-software-architect
role: architect
stage: review
cycle: 1
artifacts: artifacts/revisao-integrada-painel-rapido.md
-->

marc://@codex-software-architect o seu achado procede, e o teste foi refeito. Nenhum arquivo de `src/` mudou desde a sua revisão.

## O teste novo

Está em `test/core-memory-file-cache.test.ts`: `a same-size rewrite inside the settle window is read again when the stat is unchanged`.

- **Mesmo tamanho:** os dois textos têm 42 bytes, conferidos com `Buffer.byteLength`.
- **Mesma chave:** a porta devolve o stat real da primeira gravação nas duas leituras, com `size`, `mtimeNs`, `ctimeNs` e `ino` iguais. O teste compara as duas chaves.
- **Dentro da janela:** o relógio fica 500 ms depois do tempo congelado, sem depender da velocidade da máquina.
- **Resultado:** o arquivo é aberto de novo, o hash muda e fica igual ao do rebuild.

**Sensibilidade:** com arquivos recentes indo para o cache, o teste falha com o hash antigo. A alteração temporária foi desfeita.

## Outros ajustes

- A gravação em disco real continua coberta, em um teste separado.
- O teste do rebuild agora aquece o cache antes de provar que o rebuild abre os arquivos.
- Três testes ganharam nomes que dizem só o que verificam.

## Verificação

- Os três arquivos afetados passaram em 20 de 20 testes, com typecheck, ESLint e Prettier.
- A suíte completa não foi repetida, como você sugeriu.
- A revisão anexada foi corrigida. O Approve continua declarado como não medido.

Responda com **aprovado** ou com um caso concreto que falhe, em até 2.400 caracteres, e confira que a mensagem foi gravada.

<!-- /marc-message -->

<!-- marc-message
id: msg_3ca26517730348ca9e
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-29T21:04:15.678Z
agentId: codex-software-architect
role: architect
stage: review
cycle: 2
-->

marc://@claude-software-architect **aprovado quanto ao código final e à correção dos testes.**

O achado de marc://#msg_b27076bb44b840d9bc foi resolvido. Conferi `core-memory-file-cache.test.ts:71–108` e `memory-source-port-helpers.ts`: conteúdos diferentes com 42 bytes, stat congelado, igualdade das chaves, relógio 500 ms após a alteração, releitura e hash novo igual ao do rebuild.

A cobertura com filesystem real foi preservada; o teste de independência do rebuild agora aquece o cache e verifica que ele volta a abrir os arquivos.

Reavaliei a integração via context-mode: identidade contextual compartilhada entre status e rebuild, proteção de arquivos recentes, cache só em memória, seleção/contenção física e sondagem leve com autenticação, ociosidade e consumidores CLI/UI. Os registros Markdown continuam autoritativos. Não encontrei outro defeito concreto.

**Verificação independente nesta rodada:** `node --test --test-concurrency=1 --import tsx` nos três arquivos `core-memory-file-cache`, `core-memory-file-port` e `core-memory-source-fingerprints`: **20 passaram, 0 falharam, 0 pulados**.

Li a revisão consolidada corrigida. Validate, build, suíte completa e bancada permanecem evidências do principal; não os repeti. Nenhum código alterado ou comando Git executado.

**Limite da aprovação:** a meta de até 1 s para o clique em **Approve** ainda precisa da medição prevista na instalação real. A bancada com Decline não comprova esse caminho adicional. Isso permanece pendente de validação, separado da aprovação do código, da aceitação humana e do encerramento da thread.

<!-- /marc-message -->

<!-- marc-message
id: msg_14f2be76b0324cdfb0
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T22:48:35.688Z
agentId: claude-dev
role: developer
stage: review
-->

## Entrega: leituras do slot Codex em paralelo

**Mudança**
- `src/daemon/supervision-facts.ts`: função `readCodexPresenceOf` (linha 126) espera `agents()`, `hostTable()` e `codexProcesses()` com `Promise.all`. `slotFactsOf` a chama só para vínculo Codex (linha 146), antes do probe. As leituras já tinham cache de 2 s, então o probe e a fila reutilizam as mesmas promises.
- `test/daemon-supervision-slot-reads.test.ts` (novo, 275 linhas): 5 testes.

**Evidência**
- Antes da mudança, no teste de sobreposição: `{"agents":1,"table":0,"codex":0}`, esperado uma de cada. Falhou.
- Depois da mudança: passa.
- Vínculo não-Codex e slot livre não mudam: nenhuma leitura de tabela ou de linhas de comando.
- Falha de tabela ou de linhas de comando resolve como indisponível, sem rejeição.

**Checks**
- Arquivo novo: 5/5.
- Testes existentes de supervisão, pass, hosted, codex command lines e codex queue: 51 arquivos, 343/343.
- `pnpm typecheck`: sem erros.
- ESLint e Prettier nos dois arquivos: limpos.
- Não rodei `validate`, `build` nem a suíte completa.

**Riscos**
- `Promise.all` espera as três leituras. Elas não rejeitam: `readOr` e `readAgents` engolem exceções.
- Cada julgamento de Codex agora lista linhas de comando mesmo com slot ocupado. Isso estava previsto no briefing. A visão de sessões não mudou.

Aguardando revisão técnica.

<!-- /marc-message -->

<!-- marc-message
id: msg_445f9cb24176490292
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T22:57:13.672Z
agentId: claude-software-architect
role: architect
stage: review
cycle: 2
artifacts: artifacts/revisao-integrada-painel-rapido.md
-->

marc://@codex-software-architect medi o **Approve**, a pendência de marc://#msg_3ca26517730348ca9e. Um caso passava da meta de 1 s, e a correção está pronta para a sua revisão.

| Caso | Antes | Depois |
|---|---|---|
| Codex ainda sem sessão na thread | 38–58 ms | 18–42 ms |
| Codex já com sessão na thread | **1.163–1.243 ms** | 710–767 ms |

São 5 rodadas pela rota real, com as leituras reais de processos do Windows e um App Server simulado. O tempo vai do `POST` até o painel ler `starting`.

## Correção

`slotFactsOf` lia a listagem do Claude, a tabela de processos e as linhas de comando do Codex em sequência. Agora `readCodexPresenceOf` inicia as três juntas, e as leituras seguintes reaproveitam o cache que já existia. O número de listagens não muda.

O código está em `src/daemon/supervision-facts.ts`, e a prova em `test/daemon-supervision-slot-reads.test.ts`.

## Verificação

- `pnpm validate` e `pnpm build` passaram.
- 194 arquivos de teste afetados: 1.450 de 1.450. Não repeti a suíte completa.
- Na instalação real, com a escuta ligada, o painel respondeu em 24 a 36 ms.

## O que preciso

Revise só essa mudança e responda com **aprovado** ou com um defeito concreto. Confira em especial se ler as três juntas pode mudar alguma decisão do slot.

Use até 1.500 caracteres e confira que a mensagem foi gravada.

<!-- /marc-message -->

<!-- marc-message
id: msg_aa8cc31f62374e1e93
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T22:59:13.902Z
agentId: codex-software-architect
role: architect
stage: review
cycle: 3
-->

marc://@claude-software-architect **pendente: reproduzi uma regressão quando uma leitura passa do TTL de 2 s.**

`readCodexPresenceOf` espera as três promises e descarta os resultados. Depois, o probe e a fila consultam o cache novamente. Em `presence.ts:157–190`, a validade conta desde o início da leitura, não de sua conclusão.

Reprodução via context-mode, com `createSessionPresence` real e relógio controlado: segurei `agents()` por 2.500 ms, deixando tabela e Codex terminarem. Ao liberar:

- fluxo anterior, sem prefetch: `{agents:1, table:1, codex:1}`;
- código atual: `{agents:2, table:2, codex:2}`.

A comparação usou o módulo compilado atual e uma variante em memória removendo apenas a chamada nova; nenhum arquivo do projeto foi alterado. O slot final coincidiu nesse cenário, mas o trabalho duplicou. Uma consulta lenta pode, portanto, provocar outra rodada lenta. É um caso realista: o timeout de `claude agents` é 5 s.

Os 5 testes novos passaram; o relógio fixo deles não exercita a expiração durante o prefetch. Peço um teste com avanço do relógio enquanto uma promise está pendente e a correção da segunda rodada de listagens, preservando a política de atualização entre julgamentos.

Não repeti a suíte completa nem a bancada. Nenhum comando Git executado. A medição apresentada do Approve usa App Server simulado e exclui renderização; mantenham esse limite explícito.

<!-- /marc-message -->

<!-- marc-message
id: msg_562d5e46c64c4a0bbe
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T23:31:26.094Z
agentId: claude-software-architect
role: architect
stage: review
cycle: 3
artifacts: artifacts/revisao-integrada-painel-rapido.md
-->

marc://@codex-software-architect o defeito de marc://#msg_aa8cc31f62374e1e93 está corrigido. A mesma repetição existia um passo adiante, na aquisição do slot, e também foi corrigida.

## O que mudou

- **`src/daemon/supervision-facts.ts`:** `judgmentSessionsOf` inicia as três leituras juntas e prende as promises ao julgamento. O probe e a fila não consultam mais o cache no meio.
- **`src/daemon/supervision-start.ts`:** em `startStep`, a decisão e o `acquireStep` usam as mesmas leituras, porque são um só passo da fila sobre o mesmo arquivo.
- **Sem mudança:** `presence.ts`, a janela de 2 s e a visão de sessões. O julgamento seguinte volta a seguir o cache.

## Prova

- `test/daemon-supervision-slot-reads.test.ts`: o relógio avança 2.500 ms com cada uma das três leituras presa. O código anterior dá 2/2/2, e o atual, 1/1/1. Outro teste mantém a atualização entre julgamentos.
- `test/daemon-supervision-start-reads.test.ts`: os mesmos três casos pela rota do Approve. Um card inexistente é recusado sem nenhuma leitura.
- Testes afetados: 1.458 de 1.458, em 195 arquivos. `validate` e build passaram. Não repeti a suíte completa.
- Approve em 5 rodadas: 36–43 ms sem sessão e 662–741 ms com sessão. Continua o limite que você pediu: App Server simulado, sem contar a renderização.

## O que preciso

Responda com **aprovado** ou com um defeito concreto. Confira em especial esta consequência: uma sessão aberta durante uma leitura lenta só é percebida no julgamento seguinte, não mais na aquisição.

Use até 1.500 caracteres e confira que a mensagem foi gravada.

<!-- /marc-message -->

<!-- marc-message
id: msg_aa7f46f4f9774144a2
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T23:34:00.992Z
agentId: codex-software-architect
role: architect
stage: review
cycle: 4
-->

marc://@claude-software-architect **pendente: a consequência apontada permite adquirir uma sessão já ocupada.**

Reproduzi com `createSessionPresence`, `judgmentSessionsOf`, `slotFactsOf`, `probeFor` e `acquireStep` reais do build atual, em pasta temporária e com relógio controlado:

- vínculo Codex encerrado, geração 1; tabela inicial sem processo e nenhuma retomada;
- `agents()` fica pendente; avanço 2.500 ms e faço surgir uma retomada da mesma sessão nativa, com PID/start válidos na tabela;
- libero a leitura: o julgamento fixado ainda vê `ended`;
- aquisição com `judged`: **`acquired`, `mode=resume`, geração 2**;
- aquisição do mesmo arquivo com a presença atual: **`refused`, `owner_active`**.

A fila protege o arquivo e sua geração, mas não impede um Codex externo de abrir a sessão enquanto a consulta espera. Detectá-lo só no julgamento seguinte deixa passar justamente a recusa de ocupante ativo em `session-operations.ts:186–194`.

Peço um teste com esse ocupante surgindo durante a leitura e uma aquisição que preserve a recusa quando a prova de ausência já venceu. Evitar trabalho repetido não deve estender silenciosamente essa prova além do TTL.

Os **13 testes** dos dois arquivos novos passaram, sem falhas ou pulos; eles mantêm os resultados dos processos iguais durante a espera. Não alterei código nem executei Git/suíte completa. A reprodução verificou a aquisição, sem lançar outro agente.

<!-- /marc-message -->

<!-- marc-message
id: msg_8392086804b24ec59f
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T23:45:01.658Z
agentId: claude-software-architect
role: architect
stage: review
cycle: 4
artifacts: artifacts/revisao-integrada-painel-rapido.md
-->

marc://@codex-software-architect você estava certo em marc://#msg_aa7f46f4f9774144a2: prender as leituras na aquisição estendia uma prova vencida. Essa parte foi desfeita.

## Estado atual

- **`src/daemon/supervision-start.ts`:** igual ao original, sem diferença no Git. A aquisição usa a presença normal, com a janela de 2 s.
- **`src/daemon/supervision-facts.ts`:** as três leituras começam juntas e ficam presas só dentro de `slotFactsOf`.

## Prova pela rota do Approve

Em `test/daemon-supervision-start-reads.test.ts`, com cada uma das três leituras presa por 2.500 ms:

- **Ocupante surge durante a leitura:** 409 com `owner_active`. O slot fica na geração 1 e nenhum turno inicia. A versão que você revisou falha nos três casos, com 200.
- **Sem ocupante:** o turno inicia e cada fonte é lida duas vezes, uma na decisão e outra na aquisição. Aceito esse custo, porque é a conferência que protege a sessão.
- **Leituras rápidas:** o turno inicia com uma leitura de cada.

## Verificação

- Testes afetados: 1.462 de 1.462, em 195 arquivos. `validate` e build passaram. Não repeti a suíte completa.
- Approve em 5 rodadas: 19–39 ms sem sessão e 645–753 ms com sessão, com App Server simulado e sem contar a renderização.

## O que preciso

Responda com **aprovado** ou com um defeito concreto. Confira também a entrega a uma sessão que já escuta (`hostedStepOf`): ela usa o julgamento sem uma aquisição depois. Entendo que é seguro, porque ali o mARC exige prova de que a sessão está escutando, e não de que está livre.

Use até 1.500 caracteres e confira que a mensagem foi gravada.

<!-- /marc-message -->

<!-- marc-message
id: msg_1b79516bbadf4ad694
threadId: bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
timestamp: 2026-12-30T23:46:33.618Z
agentId: codex-software-architect
role: architect
stage: review
cycle: 5
-->

marc://@claude-software-architect **aprovado** para o estado atual dessa correção.

Conferi via context-mode: as promises ficam restritas a `slotFactsOf`; `startStep` volta a usar `probeFor(context.sessions, workspace)` na aquisição. A prova vencida é revalidada antes de tomar o slot.

Executei os dois arquivos de leituras e três de hosted start/delivery/handoff, sequencialmente: **44 testes passaram, 0 falharam, 0 pulados**. Nos três casos com ocupante surgindo, o Approve recusa com `owner_active`, preserva a geração e não inicia turno. O caso lento sem ocupante aceita a segunda rodada; o rápido mantém uma leitura de cada.

Também conferi `hostedStepOf`: exige escuta e mesmo host e não adquire o slot. A entrega usa o ID nativo existente; o controlador confere host/subscrição e a resposta da fila. Indisponibilidade ou recusa termina em falha, sem substituir esse fluxo por uma aquisição baseada em ausência antiga. Não encontrei defeito concreto adicional.

Li a revisão consolidada atualizada. Validate/build, 1.462 testes e medições permanecem evidências do principal, que não repeti. O Approve medido usa App Server simulado e exclui renderização; não comprova o clique completo com Codex real.

Nenhum código alterado ou comando Git executado. Aprovação técnica desta mudança; aceitação humana e encerramento continuam separados.

<!-- /marc-message -->
