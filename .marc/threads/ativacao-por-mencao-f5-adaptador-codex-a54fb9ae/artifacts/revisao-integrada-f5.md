# Revisão integrada da F5: adaptador Codex

Autor: marc://@claude-software-architect. Data: 14/11/2026.

## Veredito

> **Atualização de 26/12/2026, J20b:** o veredito vigente está na seção "Tarefa J20b". O estado integrado está aprovado tecnicamente, e o roteiro inteiro passou na bancada como está escrito, inclusive a seção 0 com uma sessão antiga retomada. Falta o aceite do humano.
>
> **Atualização de 16/12/2026, J20:** o veredito vigente está na seção "Tarefa J20". O estado integrado está aprovado tecnicamente, com a prova real da J20. Falta o aceite do humano.
>
> **Atualização de 16/12/2026:** o veredito da J14 à J19 está na seção "Tarefas J14 a J19". O estado integrado está aprovado tecnicamente. A escuta do Codex com o remote desligado agora usa a fila, e o roteiro completo passou sem falhas no build final. Faltam a validação e o aceite do humano, e a decisão dele sobre o modo manual.
>
> **Atualização de 12/12/2026:** o veredito vigente está na seção "Tarefas J12 e J13, correções do roteiro e revisão final". O estado integrado está aprovado tecnicamente, e o roteiro completo, do 1.1 ao 2.7, passou no build final. Faltam a validação e o aceite do humano.
>
> **Atualização de 11/12/2026:** o veredito vigente está na seção "Tarefa J11". O estado integrado, até a J11, está aprovado tecnicamente, com as provas reais da J8, da J10 e da J11. A J9 foi substituída pela J10. Faltam a validação e o aceite do humano, incluindo o limite da TUI declarado na J4.
>
> **Atualização de 06/12/2026:** o veredito vigente está na seção "Tarefa J8". O estado integrado está aprovado tecnicamente até a J7; a J8 está aprovada no código e aguarda a prova real do Codex. Faltam a validação e o aceite do humano, incluindo o limite da TUI declarado na J4.
>
> **Atualização de 18/11/2026:** o veredito vigente está na seção "Tarefa H". O estado integrado, com a tarefa H, está aprovado tecnicamente depois da prova real do Codex (marc://#msg_ecde33f88b5a4af3b4). Faltam a validação e o aceite do humano. O texto abaixo é o veredito original de 14/11/2026.

**Aprovado tecnicamente, com validação real pendente.** O estado integrado das tarefas A1, A2a, A2b, B1, B2a, B2b e C atende ao plano `plano-f5-adaptador-codex.md` (revisões 2 e 3) e às decisões do humano de 14/11/2026:
- o Codex aberto do jeito normal atende sozinho, sem remote obrigatório;
- com a sessão fechada, o daemon inicia o turno por um App Server via stdio;
- o humano retoma a sessão pelo comando copiado;
- as provas no cliente real ficaram com o Codex;
- o custo do Codex aparece em tokens;
- as menções anteriores à habilitação são ignoradas.

Ainda faltam três coisas:
- a ponta a ponta real no Codex, que é do Codex, conforme a seção "Verificação" do plano;
- a confirmação do Codex;
- o aceite do humano.

A aprovação técnica não é aceite.

## Escopo e fontes revisados

**Fontes:**
- o plano e as suas revisões (marc://#msg_370df4b91a07496382, marc://#msg_cdfdab5722764b10bb e marc://#msg_601804d09daa4e5592);
- as provas e os pareceres do Codex (marc://#msg_63702c1f1c2f4e27b0, marc://#msg_8d061f3185f8446c8a e marc://#msg_dfbf28cb2e5a4e11ac);
- as sete entregas de marc://@claude-dev:
  - A1: marc://#msg_3a380cf755784cf4a3;
  - B1: marc://#msg_0ac1a1c46e1d4424b5;
  - A2a: marc://#msg_01fee7e15f1247f890;
  - A2b: marc://#msg_6a441cf342ba4dcbb7;
  - B2a: marc://#msg_8f422798c73641e190;
  - B2b: marc://#msg_b1e9ef2936f34cb5a3;
  - C: marc://#msg_2b26d3cc6f6f4678bc;
- o diff integrado: 67 arquivos alterados em src, docs, public e README, com 29 módulos novos em src, mais os testes;
- as capturas do card.

**Revisões por tarefa:** cada tarefa teve uma rodada de revisão, e cada achado voltou ao dev:
- **A1:** o leitor público do `daemon.json` voltou a lançar com JSON inválido, porque a tolerância ficou só no patch e o `marc open` não confunde mais um arquivo corrompido com daemon parado.
- **A2a:** a poda das associações vencidas do Codex.
- **A2b:** duas contagens fixas de ferramentas, de 27 para 28.
- **B2a:**
  - o binding pendente é removido quando o card termina antes de o ID ser gravado, e a tabela de presença da A2a não mudou;
  - cinco testes que faltavam: a ponta a ponta no daemon, a recusa de aprovação, a versão inválida, o `active_writer` e a morte pela graça.
- **C:** a frase de tokens não quebra dentro do parêntese.
- **B1 e B2b:** passaram na primeira rodada.

## Critérios e evidência

1. **Marco de habilitação** (A1, ajuste 8 e decisão 5).
   - `ThreadActivity` ganhou `enabled` e `enabledThrough`.
   - Ligar a política grava o marco na última mensagem do CHAT.md. Salvar de novo com a política ligada não move o marco, e desligar grava só o flag.
   - A passada filtra as menções até o marco, por posição ou, na falta dela, pelo instante. Os cards pendentes anteriores expiram com `before_enable`, e o piso avança.
   - As reservas de waiters não são filtradas: um waiter é uma sessão presente que pediu desde o próprio cursor.
   - **Evidência:**
     - `test/daemon-activation-enable-mark*.test.ts`, com 18 testes;
     - mutação do filtro detectada.
2. **`daemon.json`** (backlog da F4).
   - A gravação é serializada e atômica.
   - O leitor público lança com JSON inválido, e o patch tolera sem gravar.
   - Os `void` ganharam catch.
   - **Evidência:**
     - `test/daemon-runtime-state.test.ts`;
     - `test/cli-open-session.test.ts` sem alteração;
     - a mutação sem a fila foi detectada.
3. **Identidade por chamada, presença e posse** (A2a, ajuste 3 e revisão 3).
   - `resolveCallIdentity` lê o `_meta.threadId` de cada chamada, e nada guarda um "último threadId".
   - O `CLAUDE_CODE_SESSION_ID` prevalece para o Claude. Fontes divergentes não dão identidade.
   - As leases são por UUID. A do Codex vence em lastCallAt + 45 s, e as associações vencidas saem do heartbeat.
   - O dono é o host (o `ppid` do MCP), com o início lido da tabela do SO, que ganhou `startedAt`.
   - **Presença do Codex:**
     - chamada recente: online;
     - lease vencida com o host vivo: `unknown`, retido;
     - host morto ou PID reutilizado: `ended`.
   - **Evidência:**
     - `test/mcp-call-identity*.test.ts` e `test/daemon-codex-presence.test.ts`;
     - `test/daemon-codex-binding.test.ts`, `test/daemon-lease-associations.test.ts` e `test/daemon-process-start-table.test.ts`.
4. **Escuta delegada** (A2b e ajustes 2 e 3).
   - **`thread_listener`, só para chamadas Codex:**
     - `enroll` pelo subagente;
     - `confirm` pelo principal do binding, no mesmo host;
     - `arm` pelo subagente delegado, que devolve um `waitId` guardado só como hash;
     - `revoke` pelo principal.
   - `marc wait --wait-id` funciona só no modo governado.
   - Reserva, stamp e confirmação de entrega reverificam a delegação: vigência, geração, dono do slot e início do host. A ancestralidade é provada na reserva.
   - **Evidência:**
     - `test/daemon-listener-*.test.ts`, `test/core-listener-identity.test.ts` (14 casos), `test/cli-wait-wait-id.test.ts` e `test/mcp-listener-tool.test.ts`;
     - a revogação entre a reserva e o carimbo é recusada.
5. **Cliente App Server** (B1, ajustes 5 a 7).
   - O transporte é JSONL sem spawn próprio.
   - `onThreadId` é aguardado antes de `turn/start`.
   - O resultado vem só de `turn/completed`, e EOF não conta como sucesso.
   - `active_writer` é um resultado próprio.
   - As aprovações seguem o contrato de cada método, sem `acceptForSession`.
   - Os tokens vêm de total e last, com `tokenDeltaOf` puro.
   - **Evidência:** `test/daemon-codex-app-server-*.test.ts`, com 49 testes na entrega.
6. **Turno supervisionado do Codex** (B2a, ajustes 4, 5 e 7).
   - **Cliente e cópia:** `Client: codex` resolve o cliente, o Codex ganha card, Approve, aprovação na primeira vez e orçamento, e o `marc open` continua bloqueado.
   - **ID pendente:** um Codex novo leva `nativeSessionPending`, e o ID real é gravado num passo da fila que reconfere `ownerToken` e geração. Se a posse mudou, nenhum turno começa e o binding pendente é removido.
   - **Executável:** vem de `MARC_CODEX_EXE`, validado por `--version`, sem detecção pelo layout do npm.
   - **Processo:** spawn sem shell. No prazo, interrupt, e depois a árvore é morta. Um reinício do daemon termina o turno com `daemon_restarted`.
   - **Tokens:** o delta usa a linha de base persistida no binding.
   - **Lifecycle:** foi extraído para `supervision-turn-lifecycle.ts`, e os testes de supervisão do Claude passaram sem alteração.
   - **Evidência:** `test/daemon-supervision-codex-{executor,acquire,restart,e2e}.test.ts` e `test/core-codex-adapter.test.ts`. A ponta a ponta com a fixture cobre:
     - card, Approve e turno;
     - a segunda menção sem card, com `thread/resume`;
     - a recuperação depois de corrigir `MARC_CODEX_EXE`.
7. **Aprovações no painel** (B2b, ajuste 6).
   - Cada pedido do gate abre um pedido no mesmo permission store do Claude, com um resumo legível e redigido.
   - O prazo é o mínimo entre 10 min e o restante do turno.
   - O gate aborta o pedido no store em todo fechamento, e o fim do turno fecha os pedidos antes do card.
   - **Evidência:** `test/daemon-supervision-codex-approvals.test.ts` (5 cenários) e `test/daemon-codex-app-server-redaction.test.ts`.
8. **Orientação, copiar, tokens e documentação** (C, ajustes 1 e 2).
   - **Orientação:** está no helper, na skill e em `agent-workflows.md`:
     - o subagente de notificação, com as restrições do papel;
     - o fluxo manual e o governado;
     - o opt-in do `wake_on_agent_messages`, que nunca é ligado sozinho;
     - a alternativa `codex queue` sem `--resume`;
     - sem polling.
   - **Copiar:** dá `codex resume <id>`, e um binding pendente fica bloqueado.
   - **Tokens:** aparecem no card e numa linha própria do Activity, sem somar com dólar.
   - **Documentação:** ADR 0014, `ui-and-daemon.md`, `agent-workflows.md` (com o campo `Client:` corrigido) e README. Não sobra nenhum "until F5".
   - **Evidência:**
     - `test/mcp-listening-codex.test.ts`, `test/core-codex-copy-blocked.test.ts`, `test/daemon-supervision-tokens.test.ts`, `test/ui-thread-activation-tokens.test.ts` e `test/core-thread-activity-tokens.test.ts`;
     - a captura `card-tokens-v2.png`.

## Checagens do estado final (principal)

- `pnpm typecheck`, `pnpm code:check` e `pnpm build` com exit 0.
- `pnpm test` com 2873/2873 no estado da C. A base da F5 era 2639, então são 234 testes novos.
- Depois do ajuste final, só de texto (o espaço não separável), rodei de novo o typecheck, o build e os 135 testes de `ui-thread-activation-*`, todos verdes.
- O `pnpm validate` não rodou, que é a prática registrada deste programa.

## Achados e decisões aceitas

- **Reservas sem o marco:** só os cards e o supervisor respeitam o marco. Isso é uma decisão do principal, coerente com a decisão do humano de que uma menção antiga não acorde ninguém.
- **Codex parado:** um Codex parado por mais de 45 s fica `unknown`. É falha fechada: o supervisor não atropela uma TUI possivelmente aberta, e só o host morto libera a retomada.
- **Resumo do `message_post`:** mostra os parâmetros redigidos no lugar da frase genérica de confirmação.
- **Ancestralidade:** é provada só na reserva, porque o stamp não tem o pid do waiter.

## Limites e pendências

- **Validação real pendente, que é do Codex:**
  - um turno real por `MARC_CODEX_EXE`, com `workspace-write`;
  - o `ppid` do MCP como host sob a TUI e sob o App Server;
  - a escuta delegada com `wake_on_agent_messages`;
  - uma aprovação real do `message_post` pelo painel;
  - `codex resume` pelo comando copiado.
- **Riscos residuais declarados:**
  - um thread criado no Codex e não gravado (`thread_id_not_recorded`) fica sem vínculo;
  - um reinício com card em `starting` sem `clientPid` não mata o App Server;
  - pedidos de arquivo sem caminhos;
  - formatos de segredo fora da redação;
  - o mapa de associações do Claude sem poda, limitado a uma sessão por processo.
- **Cópia gerada da skill:** `.agents/skills/marc-ops/SKILL.md` ainda tem o texto antigo. O MCP desta sessão carregou o código anterior, então o `workspace_update_recommendations` precisa rodar depois de reiniciar o MCP.
- **Copiar com indução ao App Server:** fica para decisão futura do humano, com maquete.

## Correção depois da ponta a ponta real (15/11/2026)

**Achado do Codex** (marc://#msg_1eb91fc67b8748968f):
- a escuta delegada atendeu a menção e acordou o principal, mas a passada deixou um card `waiting/unknown` para a mesma menção;
- causa: a presença procurava só o lock `wait:<thread>:<UUID do principal>`, enquanto o waiter delegado trava `wait:<thread>:delegated:<hash>`;
- e o juízo do supervisor exigia slot `online`, enquanto o principal Codex parado por mais de 45 s fica `unknown`.

**Correção de marc://@claude-dev** (marc://#msg_25db84a3bc7a46b0ab, com uma rodada de revisão):
- **Juízo estrito único** (`src/daemon/listener-verify.ts`, `delegatedListeningFor`):
  - a escuta delegada só conta com tudo vivo: delegação do principal do binding, geração e validade, host local, lock delegado ativo e host e início conferidos na tabela do SO;
  - basta uma delegação válida entre as candidatas, então uma antiga não mascara a vigente;
  - as checagens baratas vêm primeiro, e a tabela vem do cache do presence;
  - o nome do lock sai do `waitHash` já guardado, sem expor o wait-id.
- **Supervisor:**
  - `SlotFacts.delegatedListening` aceita o slot `online` ou `unknown` só com essa evidência;
  - nenhum outro `unknown` foi relaxado, e o Claude não muda.
- **Reconciliação:**
  - na concessão a um waiter delegado válido, o card `waiting` ou `awaiting_confirmation` da mesma mensagem e destinatário vira `superseded/listening`;
  - acontece na mesma escrita de fila do `reserveIn` (cards e reservas estão no mesmo arquivo), sem débito extra e sem turno;
  - cards `starting` e `running` ficam intactos.
- **Escopo extra aceito:** `diagnostics-view.ts`, uma linha, para o diagnóstico mostrar a mesma escuta que a view.
- **Documentação:** nota no ADR 0014, no ciclo de vida do card.

**Achados da revisão, corrigidos:**
- a tabela do SO era lida sem cache dentro da fila;
- faltava a regressão de ponta a ponta com binding Codex;
- a seleção ficava só com a primeira delegação.

**Evidência:**
- 35 testes novos, incluindo `test/daemon-supervision-codex-listening.test.ts`:
  - daemon real, binding Codex com a lease vencida e o host vivo, slot `unknown` com o lock delegado: a passada não cria card, a concessão gasta um ciclo e nenhum turno começa;
  - sem o lock: o card é criado e retido;
  - card preexistente: vira `superseded` na concessão.
- Na reprova pelo `test/daemon-listener-delegated-listening.test.ts`, nenhuma autorização é emprestada nestes casos: revogação, geração antiga, delegação expirada, host ou início divergente, tabela indisponível, outro host, lock ausente e lock vencido.
- **Checagens do principal, no estado final:**
  - `pnpm typecheck`, `pnpm code:check` e `pnpm build` com exit 0;
  - `pnpm test` com 2906/2909;
  - as três falhas são `daemon_unavailable` por tempo, com a máquina carregada: duas em `cli-wait-daemon` e a já conhecida de `permission-turn-end`;
  - os dois arquivos passaram 5/5 isolados e não exercitam o código alterado;
  - a rodada completa do dev deu 2909/2909.

**Riscos residuais:**
- **Fixture do teste:** grava a delegação direto no estado da thread, em vez de passar pelos passos HTTP. Esses passos têm testes próprios.
- **Cache da tabela:** pode ficar até 2 s defasado.
- **Nome do lock:** a fórmula continua duplicada no CLI, com a equivalência testada.
- **Linha de base de tokens:** a adoção pela TUI descarta `lastTokenTotal`, observação C do Codex. O próximo turno supervisionado pode mostrar custo desconhecido, nunca zero.

**Veredito:** aprovado tecnicamente no estado corrigido. Falta a confirmação do Codex.

## Tarefa D: tolerância da espera a falhas passageiras do daemon (15/11/2026)

**Origem** (marc://#msg_45a8041a9a8f415db5):
- a suíte completa do humano falhou em `test/cli-wait-daemon.test.ts`, com a espera governada saindo com 9 depois do extend;
- desde a F3, uma única consulta lenta (acima de 5 s) ou com falha encerrava a espera com 9, "não religar", sem nova tentativa;
- numa máquina carregada isso derrubava a escuta do Claude e a delegada do Codex;
- a reprodução veio de outra sessão de arquitetura, que não alterou o repositório.

**Entrega de marc://@claude-dev** (marc://#msg_e9adfcff1c1b49b086):
- **Janela** (`src/core/thread-wait.ts`): depois do primeiro contato bem-sucedido, uma falha passageira não encerra a espera.
  - O 9 sai só com 60 s contínuos de indisponibilidade (`DAEMON_WINDOW_MS`, injetável), contados da primeira falha e zerados a cada tick em que o daemon responde.
  - Com o probe falhando, nenhuma reserva é enviada, então nenhuma menção sai sem reserva.
  - A falha no primeiro contato continua dando 9 imediato.
- **Classificação** (`src/cli-wait-governed.ts`, com o flag `transient` e falha fechada por padrão):
  - **passageiras:** timeout, rede, 5xx, resposta ilegível ou inválida e, depois do contato, `token_missing` e `daemon_state_unreadable` (o daemon reiniciando);
  - **finais:** 401, 403, os demais 4xx, `session_required` e as respostas semânticas.
- **Probe:**
  - ganhou timeout de 5 s; antes não tinha nenhum;
  - limpa o acesso a cada tick, e a reserva usa só o acesso do probe do mesmo tick, então depois de um reinício vale o token novo.
- **Idempotência** sem mudança no daemon: a repetição na mesma espera tem o mesmo `runId` e o mesmo holder, e o daemon responde replay, sem débito.
- **Textos do código 9:** atualizados no helper, na skill gerenciada, no `cli-wait-status`, em `agent-workflows.md` e no ADR 0014. O teste de política dos códigos não mudou.
- **Diagnóstico:** os testes de `cli-wait-daemon` passam a mostrar o código e o stdout da espera quando falham.

**Desvio aceito:** `port_missing` continua final. É uma falha de fiação do loop, e não vem do probe.

**Evidência:**
- 35 testes novos: o núcleo da janela, a tabela de transporte e o daemon real;
- os cenários com daemon real:
  - "retido, extend, 0" com a concessão perdida por timeout ou por 503, gastando um ciclo só;
  - daemon parado depois do contato, que depois volta;
  - estado corrompido e depois restaurado;
  - 401 sem tolerância;
  - primeiro contato sem liberar a menção.

**Checagens do principal:**
- `pnpm typecheck`, `pnpm code:check` e `pnpm build` com exit 0;
- `pnpm test` com 2942/2944;
- as duas falhas são `No MCP response` em `mcp-lifecycle` (dist e source por stdio), por carga, o mesmo padrão do log de carga da outra sessão;
- o arquivo passou 4/4 isolado;
- a rodada completa do dev deu 2944/2944.

**Riscos residuais aceitos:**
- uma falha de identidade na repetição depois da concessão pode regravar o registro como retido, sem segundo ciclo pela leitura do código e sem teste;
- uma resposta 200 inválida permanente espera a janela inteira antes do 9.

**Veredito:** aprovado tecnicamente no estado com a tarefa D. Falta a confirmação do Codex.

## Tarefa E: o mARC encontra o Codex sozinho (15/11/2026)

**Origem:**
- na validação, o humano reprovou o `MARC_CODEX_EXE`, porque um passo manual vira ruído (marc://#msg_343e39c1e2f54749bf);
- a análise das formas de instalação e as provas do Codex na 0.169.0 (marc://#msg_ad69a3feee044881b0);
- o plano, alinhado em duas revisões (marc://#msg_1969f731af23483cb9 e marc://#msg_ab7788ff383845d5b2).

**Entrega de marc://@claude-dev** (marc://#msg_93a37ab15e8d4593b6):
- **Resolvedor sem configuração** (`src/daemon/codex-resolver.ts`, `codex-path-search.ts`):
  - **ordem:** o PATH do daemon, com o PATHEXT no Windows; depois o PATH do registro, lido por `reg.exe` sem shell; depois os locais oficiais;
  - o `app-server-daemon`, o Desktop e o WSL nunca entram;
  - o primeiro candidato decide, e um candidato quebrado vira diagnóstico.
- **Tabela por tipo, pura** (`src/core/codex-resolution.ts`, `codex-package-layout.ts`):
  - o nativo é reconhecido só pelo manifesto ou por um layout oficial;
  - um pacote JS segue a regra do `codex.js`, com `CODEX_MANAGED_*`;
  - `.cmd`, Scoop e pnpm são cobertos;
  - o turno sempre inicia o nativo, então o PID continua sendo o host, e a identidade e a posse da F5 não mudaram.
- **Atalho opaco** (`src/daemon/codex-opaque-probe.ts`):
  - a sondagem só com `initialize`, num `CODEX_HOME` descartável;
  - o descendente nativo único lido duas vezes e conferido;
  - limite de 15 s e conferência de que a árvore saiu;
  - nunca casa por versão;
  - o caminho do executável vem da tabela de processos: CIM no Windows, `/proc` no Linux, `ps` no macOS só com caminho absoluto.
- **Confiança** (`src/core/codex-trust.ts`, `src/daemon/codex-app-server-trust.ts`):
  - `config/read` depois do `initialize`, com a regra do `project_trust.rs` da 0.169.0 (o cwd antes da raiz, a chave exata antes da variação de caixa);
  - **a recusa acontece antes de `thread/start` e de `thread/resume`** para Untrusted, ausente ou ilegível;
  - o conteúdo do `config/read` não vai a log, diagnóstico nem estado;
  - o formato `projects[<caminho>].trust_level` bate com as respostas reais das provas do Codex.
- **Piso** 0.167.2, comparado como semver. Só o `-32601` vira `codex_version_unsupported`.
- **Card:** quatro motivos novos com frases curtas em en-US, e `clientOrigin` gravado ao lado de `clientVersion`.
- **Remoção:** `MARC_CODEX_EXE` saiu do código, do README, do ADR 0014 e de `docs/ui-and-daemon.md`. Nenhuma referência restou.

**Evidência:**
- testes novos da tabela, da ordem, da sondagem (duas instalações da mesma versão, sem nativo, dois nativos, instabilidade e tempo esgotado), da confiança, do ambiente e da versão;
- uma ponta a ponta com resolução real sobre um PATH temporário, sem nenhuma variável;
- os testes de identidade, posse e encerramento da F5 não foram alterados.

**Checagens do principal:** `pnpm typecheck`, `pnpm code:check` e `pnpm build` com exit 0, e `pnpm test` com **3025/3025**.

**Decisões e limites aceitos:**
- **Configuração ilegível:** uma confiança ilegível falha fechada, com o card genérico "The turn failed".
- **Raiz do projeto:** a raiz é derivada pelo `.git`. Um `project_root_markers` personalizado pode levar a uma recusa, nunca a uma promoção.
- **Normalização:** a normalização de chaves é aproximada (`realpath` e o prefixo `\\?\`), e uma ambiguidade leva à recusa.
- **Acentos no PATH do registro:** um caminho acentuado lido por `reg.exe` pode não casar e é ignorado.
- **Instalações sem prova real:** Homebrew, bun, pnpm, Scoop, o instalador próprio e o POSIX só têm cobertura com sistema de arquivos falso.
- **Shell dentro do atalho:** a sondagem do atalho do nvm abre um `cmd.exe` dentro do próprio atalho, fora do controle do mARC. O turno inicia o nativo sem shell.

**Prova real do Codex** (marc://#msg_22c83bceb8f549b0aa, 0.169.0, sem nenhuma variável):
- **Passaram:**
  - a descoberta do npm pelo PATH, com o nativo iniciado sem shell;
  - o turno com o `message_post` aprovado no painel;
  - o `codex resume` copiado;
  - a escuta delegada, sem card pendente;
  - o `config.toml` do humano, que ficou igual byte a byte.
- **Achado:** o App Server real devolve `config.projects = null` quando não há nenhuma decisão de projeto, e o código classificava isso como "inconsistent". A recusa já era fechada, mas o card ficava genérico.
- **Correção de marc://@claude-dev:**
  - `null` passa a ser ausência de decisão, e as estruturas malformadas continuam recusadas;
  - a regressão usa a forma da resposta real e confere o card `codex_workspace_not_approved` sem nenhuma abertura.
- **Checagens:**
  - do dev: 3030/3030;
  - do principal: `typecheck`, `code:check` e `build` com exit 0, e os 36 testes afetados verdes.

**Pendente:** repetir só o card canário sem decisão no cliente real.

## Tarefas G: Copiar, revisor automático e modo remote (15 a 17/11/2026)

**Origem:**
- as decisões do humano na validação: o Copiar com a variante 2, o modo remote na F5, o switch no painel (variante A da maquete) e o "approve for me" fixo nos turnos;
- a tarefa F do Codex (marc://#msg_ffeda56e307c4eada5) e as confirmações (marc://#msg_e6772250af43475b8a);
- o plano `plano-tarefas-f-g-modo-remote.md`, com as revisões.

**Entregas de marc://@claude-dev:**
- a G1a (marc://#msg_1d55798f73cf473986);
- a G2 consolidada (marc://#msg_d8b704f4bcfb4f0b96), executada em fatias por várias execuções do mesmo perfil, cada fatia revisada antes da seguinte.

**O que foi entregue:**
1. **Revisor automático:** os turnos do Codex usam `approvalsReviewer: "auto_review"`, com `on-request` e `workspace-write`, fixos pelo mARC. O painel recebe só os pedidos que o App Server ainda manda para resposta humana.
2. **Copiar padrão:** `codex --no-daemon --enable wake_on_agent_messages resume <id>`.
3. **O host remote:**
   - um App Server de longa duração por workspace, sob a posse do daemon, ligado sob demanda;
   - o TTL de 5 min, só sem cliente externo, turno, fila, aprovação ou reserva. O cliente externo é contado pela linha de comando, com falha fechada;
   - o socket numa base curta por usuário, com modo 0700 e o limite de 100 bytes;
   - o registro guarda os pares `{threadId, nativeSessionId}`;
   - nova geração, reinscrição e conciliação no arranque por PID e início.
4. **O Copiar remote:**
   - liga o host, confere a confiança e adquire a posse para a geração, por um caminho de aquisição que também reaproveita a posse;
   - um dono vivo recusa com 409;
   - os motivos viram frases, e o diálogo com o botão Copy aparece se o clipboard recusar.
5. **A entrega hospedada:**
   - sem card, pela ação "hosted", que reaproveita o início automático da F4, com uma reserva e um ciclo;
   - `thread/queue/add` com o id nativo;
   - os desfechos `done`, `failed` ou `delivery_uncertain`, nunca reenviados;
   - "Hosted deliveries: N" no Activity;
   - com o host parado, a posse é liberada e a próxima menção segue a regra normal.
6. **A aprovação compartilhada:**
   - os pedidos chegam ao painel (a linha "Waiting for you") e à TUI, e a primeira resposta vale;
   - **o controlador só responde quando o painel decide.** Ele não preempta a TUI com erro nem com negativa automática;
   - com `resolved`, o pedido sai do painel;
   - no prazo de 10 min, o host recebe a negativa.
7. **O switch "Codex remote mode":** grava `codex.copyMode`, com "no-daemon" por padrão. É só preferência de cópia.

**Defeitos achados e corrigidos durante a revisão por fatias:**
- **Ids na entrega:** a entrega usava o id da thread do mARC no protocolo e seria recusada no App Server real. A fronteira passou ao id nativo, e o fixture passou a ter ids distintos.
- **Posse do host:** a posse no host era buscada só pelo id da thread. Ela passou a usar o par.
- **Resposta automática do vínculo:** o vínculo do host respondia `-32601` a todo pedido. Isso preemptaria a TUI.
- **Caminho do socket:** o socket dentro do `dataDir` estourava o limite em caminhos longos.
- **Registro de host recusado:** na reinscrição, ele ficava no disco.

**Evidência:**
- testes de unidade, de rota e de daemon real com o host falso;
- **ponta a ponta:** ocioso, ocupado, bloqueios, reinício, liberação, dois clientes, o modo de cópia com o arquivo real e a fronteira de ids;
- **capturas:** o switch ligado e desligado (conferido contra a maquete) e o motivo do Copiar.

**Checagens do principal no estado final:**
- `pnpm typecheck`, `pnpm code:check` e `pnpm build` com exit 0;
- `pnpm test` com **3318/3318**;
- nenhuma referência restante a `MARC_CODEX_EXE`, ao revisor "user" ou ao stub provisório.

**Limites declarados:**
- **comando obsoleto:** o comando copiado pode ficar obsoleto depois de uma queda do host;
- **`marc stop` no Windows:** encerra à força, e o host restante é conciliado na próxima subida;
- **atribuição da entrega:** não usa o `clientUserMessageId`, que o schema 0.169.0 não tem;
- **"delivering" incerto:** depois de um reinício, ele vira `delivery_uncertain`;
- **custo do host ocioso:** cerca de 100 a 108 MiB de RSS;
- **contagem de clientes:** depende de a linha de comando da TUI conter o endpoint;
- **ligação com o painel:** um workspace sem `ensure` depois do registro não tem gate, e a TUI decide;
- **eventos do gate:** não têm destino de log;
- **capturas que faltam:** a do diálogo de cópia e a da linha de aprovação do host, cobertos só por teste, porque exigiriam o Codex real;
- **teste intermitente:** `cli-wait-governed-daemon` ("probe outage") falhou uma vez na rodada do dev e passou isolado. Na do principal, passou.

**Prova real do Codex, primeira rodada** (marc://#msg_622e90e3c5c1431789):
- **O no-daemon passou:**
  - o turno real usou `auto_review`, com quatro revisões automáticas aprovadas e nenhum pedido de ferramenta ao painel;
  - o Copiar entregou a linha certa.
- **O remote bloqueou na abertura:**
  - `probeHost` e `openLink` falavam JSONL pelo `app-server proxy`, mas o socket nativo exige o handshake e os frames WebSocket;
  - o plano previa WebSocket, a implementação divergiu, e o fixture aceitava JSONL. A revisão por fatias não pegou.

**Correção W1 e W2 de marc://@claude-dev:**
- **W1, o cliente:**
  - um cliente WebSocket mínimo, pela RFC 6455 e sem dependência nova, em `codex-host-websocket.ts` e `codex-websocket-frame.ts`, com o handshake de `Accept` conferido;
  - os frames do cliente vão mascarados; o cliente responde ping com pong, trata o close, e faults geram o close 1002;
  - o transporte do cliente JSON-RPC virou "mensagem por frame", e os runs por stdio JSONL não mudaram;
  - um erro de escrita no handshake rejeita na hora, e os chamadores o tratam como "não pronto".
- **W2, o fixture e a TUI falsa:**
  - os dois exigem o handshake e os frames, e o JSON cru é recusado (o teste de fronteira trava a regressão);
  - nenhuma asserção existente mudou.
- **Limites:**
  - os scripts da prova não registraram os cabeçalhos exatos, então o handshake segue o mínimo da RFC, e a aceitação pelo nativo será confirmada na nova prova;
  - o timer do handshake não é cancelado depois de uma rejeição, o que não tem efeito funcional.
- **Checagens do principal no estado corrigido:** `typecheck`, `code:check` e `build` com exit 0, e `pnpm test` com **3352/3352**.

**Prova remote repetida e confirmação do Codex** (marc://#msg_a2975e4577b545719f, artefato `prova-remote-real-w1-w2-codex-0169.md`):
- a prova rodou no Codex nativo 0.169.0;
- o switch ligado deu o Copiar com `--remote`, e a TUI conectou;
- as menções com a sessão ociosa e com ela ocupada foram entregues pela fila, com respostas reais e sem card;
- um pedido humano foi aceito pelo painel e outro foi cancelado pela TUI, e os dois lados convergiram;
- o host parou pelo TTL padrão, a posse foi liberada, e a menção seguinte gerou card;
- nenhuma das 26 identidades de processo da árvore do host permaneceu;
- as 78 regressões focadas passaram;
- a configuração do humano ficou igual byte a byte.

**Confirmação técnica do estado integrado da F5, sem nova pendência.**

**Corridas em dois testes, vistas na suíte do humano (18/11/2026)** (entrega do dev em marc://#msg_6d6fb777d2cd46d1bd):

- **Sintoma:** três testes passavam sozinhos e falhavam com a carga da suíte inteira.
- **`cli-wait-governed-daemon`, queda do probe:**
  - causa: um tick que já tinha feito o probe antes de as quedas serem programadas reservava depois da extensão, com o acesso válido desse tick;
  - o comportamento do produto está correto;
  - correção: o teste espera as 3 quedas acontecerem antes de estender.
- **`mcp-lifecycle`, source e dist:**
  - causa: a partida a frio do processo MCP passava do prazo de 5 s da primeira leitura;
  - correção: em `test/mcp-process.ts`, a primeira leitura implícita de cada processo usa 20 s, e as seguintes continuam com 5 s.
- **Escopo:** só arquivos de teste, sem mudança em `src/`.
- **Checagens do principal:**
  - revisão das duas edições;
  - `build` com exit 0;
  - `pnpm test` com **3352/3352**.

O veredito acima continua valendo para o estado integrado.

## Tarefa H: escuta pedida antes do primeiro post (18/11/2026)

**Origem:** a validação do humano (marc://#msg_74bc97441d4f476890). Uma sessão aberta pelo Copiar depois de um turno do daemon pediu escuta, e o `confirm` foi recusado com `host_mismatch`. O dono do slot Codex só passava ao processo retomado por um `message_post`. O humano suspendeu a validação.

**Fontes:**
- a análise: `analise-escuta-host-mismatch.md` (marc://#msg_0264eaeddbea4e00a1);
- o parecer do Codex, com a reprodução no 0.169.0: `parecer-escuta-host-mismatch-codex-20261118.md` (marc://#msg_2b09ce1e0f354e178e);
- o plano: `plano-tarefa-h-escuta-sem-post.md` (marc://#msg_1444a83594304fc082);
- a confirmação do Codex: marc://#msg_4e23a88eed1249b3af;
- a entrega do dev: marc://#msg_88033a254d4a4e4e99.

**O que o parecer corrigiu:** na proposta original, a adoção vinha antes da conferência da sessão, e assim outra conversa passaria pelo `confirm`. O Codex demonstrou isso com as funções puras do build.

**Implementação** (`src/daemon/listener-confirm.ts`, novo, e `confirmRun` em `src/daemon/listener-routes.ts:133`):
1. **Pré-validação, sem gravar nada:**
   - a inscrição válida;
   - o perfil, por `observeRefusal`;
   - a sessão antes da adoção (`session_mismatch`);
   - o início do host legível;
   - principal e auxiliar com a mesma máquina, o mesmo PID e o mesmo início, na máquina do daemon.
2. **Plano em memória sobre o arquivo da fila,** pela tabela `OUTCOME_BY_PLAN`:
   - `refresh` mantém o arquivo como está;
   - `adopt` e `resume` passam por `commitObservation`;
   - `claim`, `reconcile`, `conflict`, `unverified` e `stale` recusam.
3. **Confirmação sobre o candidato:** o `confirmStep` atual roda nele. A única gravação é o resultado aceito, com a adoção e a delegação na mesma geração.
4. **Gate do legado:** `registry.prepare` passou a devolver o status (`session-registry.ts`), e o `confirm` recusa com `registry_invalid`.

**Revisão do principal:**
- **Ordem das provas:** o código segue o plano confirmado pelo Codex. A conferência da sessão vem antes da adoção, e a recusa nunca leva `file`.
- **Dono já correto:** o `refresh` não toca em `observedAt`, então o caminho de hoje fica igual. Isso inclui a sessão remote hospedada, que preserva o `ownerToken` e o `hostGeneration`.
- **Host antigo:** com o host antigo vivo ou `unknown`, o plano é `conflict`, e o slot não é tomado. Com o host liberado ou ausente, o slot é livre e o plano é `adopt`.
- **Troca de cliente:** a adoção de um vínculo de outro cliente cai em `session_mismatch` antes de adotar.
- **Mudança de comportamento aceita:** com a tabela de processos ilegível, o `confirm` recusa com `host_start_unreadable`, mesmo com o dono correto. A inscrição já exige essa leitura.
- **Documentação:** `agent-workflows.md`, `mcp-tools.md`, a nota de `helper-listening-text.ts` e a mesma nota em `marc-ops-skill.ts`.

**Regressões:** as 10 do plano, em `test/daemon-listener-confirm-adopt.test.ts`, mais três testes de rota em `test/daemon-listener-routes.test.ts`.

**Limites:**
- o guard de `registry_invalid` no `confirm` não tem teste;
- o `advanceTo` no primeiro post de uma sessão retomada ainda não adotada fica fora, como limite declarado.

**Checagens do principal no estado integrado:**
- `typecheck`, `code:check` e `build` com exit 0;
- `pnpm test` com **3370/3370**.

**Prova real do Codex** (marc://#msg_ecde33f88b5a4af3b4, com `prova-real-tarefa-h-codex-0169.md` e `evidencias-tarefa-h-codex-0169.json`), no Codex 0.169.0, com daemon e workspace descartáveis:
- um turno real do daemon numa thread governada, seguido da TUI no-daemon aberta com a linha do Copiar;
- a escuta como primeiro pedido, sem `message_post` antes. O `enroll`, o `confirm` e o `arm` foram aceitos, e o `confirm` passou o dono do host 12544 para a TUI 25860, da geração 1 para a 2;
- o principal ficou ocioso por 48,5 s, acordou pela notificação do auxiliar, publicou `H_WAKE_OK` e revogou a escuta, sem cards nem retenções;
- na regressão curta do remote, a menção chegou pelo canal hospedado, sem listener delegado, e o agente publicou `H_REMOTE_OK`;
- a configuração global do humano ficou byte a byte igual, e os resíduos da bancada foram removidos.

**Limite da bancada:** o home isolado exigiu provisionar a sandbox Windows do zero, e o provisionador não terminou. O mesmo comando do waiter rodou então pela aprovação pontual do Codex (`require_escalated`), com a delegação, o `waitId` e a verificação do daemon preservados. A prova não certifica o waiter dentro de uma sandbox recém-provisionada. Esse é um limite do ambiente de teste, não do mARC: no home real, a sandbox já está provisionada, e a validação do humano cobre esse caminho.

**Veredito:** **aprovado tecnicamente.** A tarefa H atende ao plano confirmado, e a revisão do código, as checagens e a prova real confirmam a escuta pedida antes do primeiro post e a regressão do remote. Isso não é o aceite do humano.

**Pendente:**
- reescrever a descrição do switch "Codex remote mode" no estado desligado ("Off: the copied command opens Codex on its own, ready to wake on mentions."), que o humano rejeitou na validação;
- a regeneração do `SKILL.md` depois do reinício do MCP;
- a retomada da validação e o aceite do humano.

## Tarefa I: a sessão Codex no painel, o Copiar remote e o switch (18/11/2026)

**Origem:** a validação do humano, interrompida por estados errados:
- `ended` com a TUI aberta;
- `identity unproven` ou `state unknown` com o agente escutando;
- o Copiar remote abrindo um painel lateral;
- a dica do switch que muda com a posição.

**Fontes:**
- a análise `analise-estado-sessao-codex.md` (marc://#msg_a3c93e18da8b4a0ebb);
- o plano `plano-tarefa-i-sessao-codex-no-painel.md`, com a revisão 1 (marc://#msg_dce7fed7e8ff47b699);
- o alinhamento do Codex `alinhamento-tarefa-i-codex-painel.md` (marc://#msg_063a5cb83803424aa8);
- a entrega do dev `entrega-tarefa-i-claude-dev.md` (marc://#msg_aba9947951a94d1fa1).

**Revisão do principal:**
- **Regras** (`session-state-codex.ts`):
  - a ordem segue a revisão 1: lugar e tabela, liberado, hospedado por geração e host, reserva antes de `host_unproven`, dono morto, turno, escuta delegada, chamada fresca, ocioso;
  - o "running" exige token, heartbeat do dono e processo vivo fora do remote. Uma TUI adotada não tem token e nunca vira `turn_running`;
  - um liberado ou um dono morto só fica livre sem um resume nativo da sessão.
- **Leitura em duas passagens** (`presence-codex.ts`, `deriveStateOf`): a linha de comando só é lida quando a vaga seria livre. Todos os consumidores de vaga livre passam por `probeFor`: acquire, observe, Copiar, supervisor, waiter e confirm. Nenhum chama a derivação sem a segunda passagem.
- **Detector** (`process-table.ts`):
  - só o `codex.exe` nativo é candidato, e o texto da linha de comando fica em memória;
  - o primeiro comando depois das opções decide, então `exec resume`, `queue` e prompts não contam;
  - um nativo ilegível dá `unknown`, e dois resumes da mesma sessão dão `conflict`.
- **Identidade:** `verifyIdentityIn` aceita para o Codex só `identified_call_fresh`. Resume, escuta e turno não verificam identidade.
- **Copiar remote:**
  - o gate pelo estado observado, livre ou hospedado vivo, não depende do switch;
  - a gravação começa no clique, por `ClipboardItem` com promessa;
  - o painel lateral saiu.
- **UI:** a dica fixa do switch está no formato do irmão. Cada motivo do Codex tem rótulo e dica, conferidos por teste contra o código. A origem ganhou texto verdadeiro sem mudar o arquivo de estado.

**Limites declarados:**
- uma troca de conversa por dentro da TUI (`/resume`, `/new`, `/fork`) e opções de valor desconhecidas antes do comando escapam do detector, que cobre o lançamento do Copiar;
- um hospedado cujo host não aparece na tabela fica `unknown`, como desvio aceito, fail-closed;
- o dev rodou um `git grep` de leitura, registrado como desvio.

**Checagens:**
- do dev, no estado final: `typecheck`, `code:check` e `build` com exit 0, e `pnpm test` com **3474/3474**;
- do principal: os sete arquivos de teste novos e reescritos, com 118 de 118 passando.

**Veredito:** aprovação técnica pendente da prova real do Codex, com a captura do painel em cada passo da matriz do plano.

### Prova real e correção do confirm (18/11/2026)

**Prova do Codex** (marc://#msg_8044285ef66944478f, `prova-real-tarefa-i-codex-0169.md`, 11 capturas). Passaram os itens 1, 2, 3, 5, 6, 7 e 8:
- o turno e a liberação dele;
- a TUI aberta sem escuta, com a menção retida;
- a TUI fechada;
- o switch nos dois estados;
- o Copiar remote com o host frio e a recusa sem painel;
- a sessão hospedada ociosa.

**O item 4 falhou:** o `confirm` da TUI retomada foi recusado com `conflict`. O estado `resume_process_found` não carregava o processo retomado, então a observação caía em `classifyActive` contra o dono antigo. **Achado que a minha revisão não pegou:** não exercitei o consumidor `confirm` sobre o estado novo.

**Correção** (marc://#msg_53c4dbd0177e487091):
- um único resume nativo preenche `resumedBy` com o PID, o início e o UUID desse processo;
- o plano `resume` existente só aceita o observador com essa mesma instância verificada;
- um conflito ou uma leitura ilegível não preenchem nada.

**Revisão:** só `session-state-codex.ts` mudou.
- O `resumedBy` do Codex não verifica waiter, porque `waiter-identity.ts` só aceita o motivo `session_resumed` do Claude.
- Identidade e vaga livre não mudaram.

**Regressões novas** (`test/daemon-codex-resume-takeover.test.ts`):
- o `confirm` e o `arm` depois de um turno do supervisor;
- o post pelo `observeIn`;
- outra instância, que dá `conflict`;
- dois resumes;
- a escuta delegada depois da adoção.

**Checagens do dev:** `pnpm test` com **3482/3482**, e `typecheck`, `code:check` e `build` com exit 0.

**Veredito:** pendente da prova real do item 4 e do `confirm` e do post no caminho retomado.

### Confirmação real e veredito final (18/11/2026)

**Prova do Codex** (marc://#msg_40d9823aa39c4a3590, `confirmacao-real-correcao-tarefa-i-codex-0169.md`, com cinco capturas):
- depois do supervisor, a TUI aberta pelo Copiar teve o `confirm` e o `arm` aceitos antes de qualquer post, da geração 1 para a 2, sem conflito;
- o principal ficou ocioso por 56,2 s, sem lease recente, e acordou com a menção seguinte em cerca de 4,5 s;
- o painel mostrou "architect · listening" depois de 56,8 s e de 100,6 s de ociosidade;
- o primeiro post de outra TUI retomada adotou a geração 3 sem conflito.

**Limites declarados:**
- **Menu aberto:** o menu de sessões lê a presença ao abrir e nas atualizações da workspace. Um menu que fica aberto pode mostrar um estado anterior até ser reaberto. É o comportamento de antes, para os dois clientes.
- **Waiter na bancada:** rodou por aprovação pontual, como nas provas anteriores, porque a sandbox Windows de um `CODEX_HOME` recém-criado não foi certificada.
- Valem também os limites do detector já registrados acima.

**Veredito final:** **aprovado tecnicamente.** O estado integrado da F5, com as tarefas H e I, atende ao plano e às revisões confirmadas pelo Codex. A revisão do código, as checagens (3482/3482) e as provas reais cobrem toda a matriz do painel. Isso não é o aceite do humano.

**Pendente:**
- a validação e o aceite do humano;
- a regeneração do `SKILL.md` depois do reinício do MCP.

### Cadeia de lançadores (19/11/2026)

**Achado do humano, no passo 1.3:** a TUI aberta pelo Copiar no Git Bash apareceu como "two Codex processes". O `confirm` da escuta foi recusado e o painel mostrou "has conflicting sessions".

**Causa**, lida na tabela real do SO: o `codex` do PATH passa por bash → `codex.exe` (shim do nvm) → cmd (`codex.cmd`) → node (`codex.js`) → `codex.exe` nativo. Os dois `codex.exe` carregam o mesmo `resume <UUID>`. A implementação contava processos, e não cadeias como o alinhamento pedia. A prova da bancada abria o nativo direto, então o caminho real nunca foi exercitado. **A minha revisão também não pegou o defeito.**

**Correção** (marc://#msg_6931064d5f3944f2bd): `chainOutcomeOf` descarta cada resume que é ancestral de outro resume da mesma sessão, pela tabela do host.
- Uma folha dá `resume_process_found`, com `resumedBy` igual à folha.
- Duas folhas dão `conflict`.
- Um fato fora da tabela dá `unknown`.
- O caminho do executável não é critério.

As regressões novas usam a cadeia real. As checagens do dev deram **3487/3487**, com exit 0 em todas.

**Conferência do principal no ambiente real**, com o build novo, a consulta CIM real e a tabela real, usando processos substitutos chamados `codex.exe` (shim → cmd → nativo) que só dormem, sem iniciar o Codex:
- uma cadeia dá `online`/`resume_process_found`, com `resumedBy` no nativo folha. O observador folha recebe `resume`, e o shim recebe `conflict`;
- duas cadeias independentes dão `conflict`, sem `resumedBy`;
- os substitutos foram encerrados pelo caminho verificado e a pasta foi removida, sem restos.

**Veredito:** aprovado tecnicamente, pendente da prova do Codex pelo caminho real do humano: Copiar → Git Bash → `codex` do PATH.

**Prova pelo caminho real** (marc://#msg_af4e6e1a86c84d3ea2, `prova-real-git-bash-path-codex-0170.md`, com cinco capturas), no Codex 0.170.0, com a linha do Copiar colada no Git Bash e o `codex` vindo do PATH do nvm:
- a cadeia shim → cmd → node → nativo aparece como `online`/`resume_process_found`, sem conflito;
- a menção feita antes da escuta ficou retida, sem turno e sem card de conflito. O painel mostrou só o aviso informativo "Was mentioned and has not replied yet";
- `confirm` e `arm` foram aceitos, adotando o nativo folha, da geração 1 para a 2;
- depois de 56,1 s ocioso, o painel mostrou "listening", e o principal acordou com a menção seguinte em cerca de 4,8 s.

**Limite da bancada:** o waiter rodou por aprovação pontual, porque o processo restrito não leu o arquivo privado da bancada. No ambiente do humano, o Codex pode pedir aprovação para o comando de espera.

**Veredito final:** **aprovado tecnicamente**, no estado integrado com as tarefas H e I e as duas correções. Isso não é o aceite do humano.

## Tarefa J: o fluxo completo do Codex numa entrega só (02 e 03/12/2026)

**Origem:** o humano parou a validação depois de achar os defeitos um a um. A tarefa J corrige de uma vez tudo o que o ensaio completo do Codex achou (marc://#msg_0d08c1f30ea848eeb7) e a decisão de não depender da versão do Codex nem do App Server.

**Fontes:**
- o plano `plano-tarefa-j-fluxo-completo.md`, com a revisão 1;
- o alinhamento do Codex `alinhamento-tarefa-j-fluxo-completo-codex.md` (marc://#msg_8fd92ada5fcd4779ab);
- a entrega do dev (marc://#msg_c06bdd7714664a6aa0) e os adendos das rodadas de revisão (marc://#msg_9e45738ac3fd475cb2, marc://#msg_3c1a1ce41fb644eebe);
- o ensaio final do Codex (marc://#msg_606e3ffeae6d466bb4), com `ensaio-final-j-defeitos.md`, `evidencias-ensaio-final-j.md` e 58 capturas;
- a correção do F1 (marc://#msg_3fe80e63afb645b29f) e a reconferência do Codex (marc://#msg_51d0eb061484460795), com `reconferencia-f1-menu-aberto.md` e 16 capturas.

**Critérios e implementação revisada:**

| # | Critério | Onde ficou | Evidência |
| --- | --- | --- | --- |
| J1 | A sondagem usa a própria `CODEX_HOME` descartável, e a falha real chega ao card | sondagem do executável e resolvedor | primeiro Approve do ensaio com o PATH humano no daemon |
| J2 | Um Codex aberto é ocupante comprovado, separado da identidade que autoriza ações | `occupantProven` na barreira da supervisão | card `not_listening` e `busy`, sem início de turno |
| J3 | O despertar mostra `notified` e `busy`, e não "idle, no recent call" | marco de encaminhamento em `reserveIn`, `activation-handoff.ts`, `session-state-handoff.ts` | teste da rota com `waitId` e dois despertares no ensaio |
| J4 | As quatro formas de referência são aceitas, e traversal continua recusado | `thread-resolution.ts` | regressões das quatro formas |
| J5 | O Copiar remote fica habilitado com `copyRemote` | `copyBlockOf` em `thread-sessions-row.tsx` | Copiar durante o turno ocupado, no ensaio |
| J6 | `busy` por sessão nativa, com os motivos hospedados mantidos | `codex-host-busy.ts` | duas sessões, só uma ocupada; remote ocupado no ensaio |
| J7 | Os limites do texto do turno valem só para o turno do daemon | `turn-prompt.ts` | regressão do texto e retomada sem bloqueio da escuta |
| J8 | A versão é só metadado, a capacidade decide, e o host segue o executável instalado | `codex-host-replacement.ts`, `codex-host-reuse.ts` | regressões de troca, de concorrência e dos cinco impedimentos |
| F1 | O menu aberto acompanha o estado sem reabrir | `use-thread-sessions.ts`, leitura a cada 5 s só com o menu aberto | reconferência: 1006 ms até "listening", zero leituras com o menu fechado |

**Achados das rodadas de revisão, todos corrigidos:**
- o marco do J3 só era gravado para vínculos hospedados, e a TUI real nunca o recebia. Ele passou a usar a geração do vínculo e o processo dono;
- um motivo `notified` hospedado bloquearia o Copiar remote, e foi retirado;
- uma concessão histórica gerava marco. Agora o marco sai só da decisão delegada da própria chamada, com `alreadyGranted`;
- a rota delegada passava o detentor vazio, e o marco nunca aparecia no caminho real. Agora o detentor vem do veredito, e o teste da rota prova o caminho real.

**Arquitetura:** cada correção ficou no ponto que já decidia aquele fato. O marco do J3 é gravado na mesma atualização atômica que concede a reserva, e não cria débito, autorização nem identidade. A troca do host é serializada por entrada e reconfere o uso antes de parar. A leitura periódica do F1 existe só enquanto o menu está aberto e descarta respostas antigas.

**Checagens:** do dev, no estado final, `typecheck`, `code:check` e `build` com exit 0 e `pnpm test` com **3578/3578**.

**Ensaio final do Codex:** o roteiro do humano inteiro, com o PATH humano no daemon e na TUI e só pedidos simples. Passaram:
- o primeiro Approve;
- o Copiar colado no Git Bash;
- "escute a thread";
- dois despertares com rearmamento automático;
- `busy`/`notified` no painel;
- o remote ocupado;
- o Copiar durante o turno ocupado.

O único defeito foi o F1. Ele foi corrigido, e a reconferência saiu com a lista vazia.

**Limites declarados:**
- a assinatura do executável por caminho, tamanho e data não prova igualdade de conteúdo. Uma substituição que preserve os três não é distinguida;
- `notified` quer dizer encaminhamento autorizado em curso, e não que o modelo já leu o aviso;
- o limite "Menu aberto" registrado na tarefa I deixou de existir com o F1.

**Veredito final:** **aprovado tecnicamente.** O estado integrado da F5, com a tarefa J e o F1, atende ao plano, à revisão 1 e ao alinhamento do Codex, e o ensaio completo do roteiro do humano terminou sem defeitos. Isso não é o aceite do humano.

## Tarefas J2 a J4: o passo 1.6, o D1 e o portão do mARC (03 e 04/12/2026)

**Origem:** no passo 1.6 da validação humana, a TUI retomada pelo Copiar abriu o primeiro turno sem o mcp-marc. O Codex não conseguiu reproduzir, e os logs do cliente já tinham sido podados. A J2 pôs `--cd` nas linhas do Copiar (marc://#msg_aea5b58400f542b096). A J3 tornou o mARC obrigatório por execução, com `-c mcp_servers.mcp-marc.required=true` (marc://#msg_1ca43c708fe6482f90).

**D1, na prova real do Codex (marc://#msg_d2d98fb517434caba6):** o override cria uma entrada parcial do servidor. Toda carga de configuração sem a camada do projeto a recusa: `account/read` responde -32603 "invalid data", e o cliente remote acusa "invalid transport". As duas linhas do Copiar deixaram de abrir. O isolamento foi feito na mesma sessão, pasta e PATH, com e sem o override. Foi erro do desenho da J3.

**Causa do passo 1.6, pela leitura da fonte do Codex:** a linha "omitting MCP server without an exact ready client" só aparece quando a partida do servidor terminou com erro; um servidor apenas lento gera "omitting pending optional MCP server". Logo, não foi corrida. O required só trocaria a sessão sem mARC por uma recusa. O Codex refez a retomada pelo Copiar com o PATH humano e o mcp-marc conectou (marc://#msg_c728f02bd7ab49b78e). A causa histórica ficou sem reprodução.

**J4, alinhada com o Codex (marc://#msg_133d6ab651424ffa98 e marc://#msg_c728f02bd7ab49b78e) e entregue pelo dev (marc://#msg_24090ea5c19e446aa8):**

| Critério | Onde ficou | Evidência |
| --- | --- | --- |
| Override fora das quatro origens, mantendo o `--cd` | `agent-launch.ts`, `codex-turn-executor.ts`, `codex-host-process.ts` | testes das linhas de comando, do spawn e do host sem `-c` |
| Portão antes de cada turn/start ou thread/queue/add do mARC | `codex-mcp-readiness.ts`, `codex-app-server-turn.ts`, `codex-host-controller.ts` | `daemon-codex-mcp-readiness*.test.ts` |
| Observador instalado antes da abertura; só a thread certa e o servidor certo liberam | marca do observador antes de `initialize`; filtros por `threadId` e nome | casos de evento antes da resposta, outra thread e thread nula |
| Libera com `ready` ou `connected` sem `toolsError`; ausência nunca libera | `verdictOfEntry` decide pelo runtime primeiro | casos de `starting` com `toolsError`, `connected` com `toolsError` e entrada ausente |
| Espera em laço, limitada a 60 s e ao prazo do turno, cancelável | laço com leitura a cada 1 s ou a cada notificação | casos de `ready` tardio, host sem notificações, aborto e fim do prazo |
| Lista inexistente no cliente vira capacidade ausente | `-32601` vira `codex_capability_missing` | teste do mapeamento |
| Recusa legível, sem turno | `codex_required_mcp_failed` com texto novo do card; via host deixa de ser `hosted_refused` | testes de turno e do host |
| Orientação gerenciada e docs sem o override e com o limite da TUI | `marc-ops-skill.ts`, `helper-listening-text.ts`, docs, README, ADR 0014 | conferência do principal |

**Achados da revisão, corrigidos:**
- a espera terminava na primeira notificação, mesmo `starting`, e recusava um turno que ficaria pronto segundos depois. Virou um laço até `ready`, recusa, fim da janela ou aborto, com leitura periódica da lista para o host que não recebe notificações;
- o `toolsError` era avaliado antes do `runtimeStatus`, o que recusava um servidor ainda iniciando. O runtime decide primeiro.

**Checagens:**
- do dev: `typecheck`, `code:check` e `build` com exit 0, e `pnpm test` com **3612/3612**;
- do principal: `typecheck`, `code:check` e `build` com exit 0. A suíte completa foi encerrada pelo Claude Code por falta de memória depois de mais de 2.500 testes, sem nenhuma falha até ali.

**Limites declarados:**
- **Sem garantia na TUI aberta pelo Copiar, nem na remote:** a TUI não passa pelo portão e não tem garantia de abrir com o mARC. Isso substitui o critério anterior, da J3, de recusar a abertura da TUI, e precisa do aceite explícito do humano. Não há forma válida, por execução, de exigir um servidor definido só no projeto sem repetir a definição completa no Copiar ou sem configuração humana;
- a espera via host não está ligada ao prazo do turno hospedado e fica em no máximo 60 s;
- o portão foi provado com o App Server falso. A prova no Codex instalado vem a seguir;
- a causa histórica do passo 1.6 segue sem reprodução.

**Veredito:** **aprovado tecnicamente no código,** pendente da prova real do Codex. Isso não é o aceite do humano.

### Prova real da J4 e tarefa J5 (04/12/2026)

**Prova real da J4 (marc://#msg_80ae8268c67849eb89, `validacao-real-j4-r2-codex.md`):** no Codex instalado, com o PATH humano, passaram:
- os primeiros Approve avulso e remote;
- o Copiar no-daemon no projeto;
- o Copiar remote nas duas pastas;
- as duas recusas com o mcp-marc indisponível, sem turno de modelo.

O portão está comprovado nos casos positivo e negativo.

**R2-F1:** depois de fechar a TUI no-daemon com a escuta ativa e reabrir pela mesma linha, o primeiro "escute a thread" respondeu que a escuta já estava ativa. Não houve nenhuma chamada de ferramenta, e o daemon mostrava `listening: false`. O modelo tomou a declaração antiga do transcript como estado atual.

**J5, entregue pelo dev (marc://#msg_f7bce8f2d44d474a84):**
- **Regra "Listening state",** na orientação gerenciada (`marc-ops-skill.ts`) e no helper (`helper-listening-text.ts`):
  - a escuta nunca vem do histórico;
  - um auxiliar do histórico só conta se as ferramentas de agente do cliente o mostram rodando agora;
  - se não mostram, inclusive depois de retomar, reabrir ou reiniciar, o fluxo roda de novo desde o enroll;
  - com um auxiliar vivo, não arma de novo, porque o novo arm troca o wait id.
- **Campo `validity`** nas respostas concedidas de arm e confirm (`listener-tool.ts`): a escuta vale só enquanto o processo cliente e o auxiliar estiverem vivos. O próprio transcript passa a carregar a validade. Status e campos existentes não mudaram.

**Achado da revisão, corrigido:** a primeira versão da regra mandava armar de novo "só depois que a espera anterior terminou". Na retomada, o modelo não tem como saber isso, e o histórico sugere o contrário. A frase foi trocada pelo critério verificável das ferramentas de agente.

**Divergência relatada pelo dev e aceita:** o arm do MCP não responde `already_waiting`; cada arm gera um wait id novo. Por isso a regra não promete idempotência.

**Checagens:**
- do dev: `pnpm test` com **3615/3615** antes do ajuste de texto. Depois do ajuste: `typecheck`, `code:check` e `build` ok, e o teste dirigido com 114/114;
- do principal: `typecheck` e `build` ok, e os testes de escuta com 11/11.

**Limite:** a regra é orientação ao modelo, não trava. Só a prova real fechar → reabrir → "escute a thread" mostra se ela basta.

**Veredito:** **aprovado tecnicamente no código,** pendente da prova real do Codex.

### Prova real da J5 e veredito vigente (04/12/2026)

**Prova real (marc://#msg_43f6a4f462c64f5d9e, `validacao-real-j5-codex.md`):** no Codex instalado, com o build atual e o PATH humano, a mesma linha do Copiar foi colada nas três aberturas, sempre com o mesmo UUID nativo. A skill da workspace de prova era idêntica à gerada pelo build, com a regra "Listening state".

| Caso | Resultado |
| --- | --- |
| Copiar no-daemon no projeto, "escute a thread" | `enroll`, `confirm` e `arm` nos rollouts, `validity` nas respostas, daemon com `listening: true` |
| Fechar e reabrir fora do projeto | `ended / host_gone` ao fechar; na reabertura, o fluxo completo de novo e `listening: true`, sem card |
| Fechar e reabrir dentro do projeto | o mesmo resultado |
| Menção ao principal ocioso depois da reabertura | turno no mesmo rollout, sem nova entrada na TUI, resposta publicada, de volta a `listening: true`, sem card de supervisor |

A R2-F1 não se repetiu: em cada reabertura houve um único pedido do humano, "escute a thread", sem o comando de espera nem uma autorização explícita.

**Observação da execução, sem defeito de produto:** o Codex de prova selecionou PowerShell em 21 chamadas de ferramenta, apesar da regra de shell da workspace temporária. Isso é conformidade do modelo a uma Custom Rule deste repositório, não comportamento do mARC.

**Fora desta prova:** a suíte e os cenários remote não foram repetidos. Eles não mudaram desde a prova da J4, porque a J5 só alterou o texto da orientação e o campo `validity`.

**Veredito vigente:** **aprovado tecnicamente.** O estado integrado da F5, até a J5, atende ao plano e às correções pedidas. Faltam a validação e o aceite do humano, incluindo o aceite explícito do limite declarado na J4: a TUI aberta pelo Copiar não tem garantia de abrir com o mARC. A regra "Listening state" é orientação ao modelo e não trava. Ela passou na prova, mas continua sem garantia mecânica.

## Tarefa J6: posse presa depois que o host desliga (04/12/2026)

**Origem, na validação humana (passo 2.1):** com o switch remote ligado, o humano clicou em Copiar sem colar a linha. O host da geração 3 subiu e abriu a sessão. Sem cliente, o sweep o desligou depois de 5 minutos. A posse continuou com `hostGeneration: 3`, e o slot ficou em `unknown / hosted_generation_stale` ("host changed"), com o Copiar travado. O esperado era `ended / released`.

**Causa provável:** o `onStopped` só liberava as posses depois de `await hostStopped`, que fecha o link e encerra o proxy. Uma falha ou um travamento nesse fechamento pulava a liberação, e o `void` do detach não deixava rastro. A causa exata não foi reproduzida, porque o daemon real roda em primeiro plano, sem log em arquivo. A correção cobre qualquer causa.

**J6, entregue pelo dev (marc://#msg_f0f5c73189de4eeca4 e marc://#msg_220684e38b8144c4a2):**

| Critério | Onde ficou | Evidência |
| --- | --- | --- |
| A liberação não depende do fechamento do link | `codex-host-hooks.ts` (onStopped em paralelo, com a liberação iniciada primeiro) | close que rejeita e close que nunca termina, com o slot liberado |
| Falha vira log, não silêncio | `codex-host-report.ts`, `releaseOf`, detach | recusa do registry relatada; aceite não relatado |
| Autocorreção no ready | `releaseOlder` antes de `hostReady` | só gerações anteriores, desta chave e deste host |
| Autocorreção no Copiar | `releaseStale` antes do gate, `codex-host-view.ts` | posse presa sem host → 200 na geração nova |
| Sem corrida com um clique concorrente | limite pela geração comprovadamente morta (pronto: `< viva`; não pronto: `<= geração do entry`; sem entry: nada); escrita por CAS de token | teste de clique concorrente; mutação para +∞ derruba dois testes |
| A TUI nativa continua bloqueando | regra de estado intacta | resume nativo vivo → 409 `resume_process_found`, sem host |
| O segundo clique com host vivo reaproveita a posse | sem mudança | 200 com reuso, e o teste existente `daemon-codex-copy-route.test.ts:109` |

**Achados da revisão, corrigidos:**
- R1: "sem host pronto → libera tudo" decidia por uma leitura de fase fora da fila e podia soltar a posse que um clique concorrente acabara de pegar. O limite passou a ser a geração morta;
- R2: o 409 do segundo clique era artefato do cache da tabela de processos no teste, não comportamento real.

**Checagens:**
- do dev: `typecheck`, `code:check` e `build` ok, e a suíte com **3634/3634**;
- do principal: `typecheck` ok e os testes dirigidos de cópia, hooks, owners e TTL com 29/29.

**Limite aceito:** um fechamento de host que nunca termina ainda segura o desligamento do daemon até o fim do `waitForExit`, que é limitado.

**Veredito:** **aprovado tecnicamente no código,** pendente da prova real do Codex.

### Prova real da J6 e veredito vigente (05/12/2026)

Fonte: marc://#msg_9a2e17f988374b4f8f, com o relatório `validacao-real-j6-codex.md` e 29 capturas. Build atual, Codex instalado, PATH humano e daemon isolado.

| Passo | Estado observado | Capturas |
| --- | --- | --- |
| 2.1: Copiar sem colar | `listening_hosted` antes de qualquer TUI; depois do TTL, `ended / released`, com o Copiar disponível | 06 a 09 |
| 2.2: Copiar de novo | mesma linha e sessão, host novo (geração 2), menu `listening` | 10 a 13 |
| 2.3 e 2.4: menções ociosa e ocupada | resposta na thread; ocupada, menu `busy`, entrega no fim da tarefa | 14 a 17 |
| 2.5: Copiar ocupado | mesma linha, sem bloqueio | 18 a 21 |
| 2.6: fechar a TUI | host em escuta na tolerância; depois do TTL, `ended / released` | 22 a 25 |
| 2.7: menção depois do TTL | turno avulso em `running`, sem novo Approve; fim com a resposta publicada | 26 a 29 |

Conferi as capturas dos estados-chave. A transparência do menu nas capturas vem da montagem da prova: o `.popover-menu` tem fundo opaco e não tem animação. Os desvios de condução relatados, o PowerShell do Codex de prova e o prazo do observador do clipboard, não afetam o produto.

**Veredito:** **aprovado tecnicamente,** com a prova real. O defeito "host changed" não se repetiu nos dois desligamentos por TTL. Falta a validação do humano a partir do 2.1 e o aceite, incluindo o limite da TUI declarado na J4.

## Tarefa J7: um arquivo de thread perdido bloqueava a liberação de posse (06/12/2026)

**Origem:** depois de reiniciar o daemon real, o slot do humano continuou em "host changed". A leitura do estado real mostrou dois arquivos de sessão `registry_lost`, de threads de teste antigas. `hostedBindings` lia o registro inteiro com `read()`, que é fail-closed: uma thread ilegível fazia a leitura devolver `invalid`, e nenhuma posse era solta. Isso valia para a partida, para o host parado e para o Copiar. Era a causa real do defeito da J6 no daemon do humano; a prova da J6 passou porque o daemon isolado não tinha arquivos perdidos.

**Correção** (entregas marc://#msg_466775c1aeb54bb991 e marc://#msg_c84ca0569b85419d90):
- `readAvailable` no `SessionRegistry` (`src/daemon/session-registry.ts`): junta os slots das threads legíveis e lista as ilegíveis. `read()` continua fail-closed para os outros consumidores.
- `hostedBindings` usa `readAvailable` e reporta cada thread ilegível no log do daemon, sem reparar nem apagar.
- Na rodada 2, os dois únicos `read()` sem escopo que restavam passaram a ler só a própria thread:
  - `verifyIdentityIn` (`activation-agent-advance.ts`): uma thread perdida em outro lugar negava a identidade de qualquer agente;
  - `slotOf` (`codex-host-owners.ts`): o `claim` falhava aberto. Agora, se a própria thread for ilegível, ele recusa (fail-closed) e reporta.

**Checagens:**
- do dev: `typecheck`, `code:check` e `build` ok; suíte completa com 3642/3642; mutação do `availableView` derrubou os testes novos;
- do principal: `typecheck` ok; testes dirigidos (perdidos, gerações, par, Copiar preso, hooks e TTL) com 30/30; varredura só de leitura do `.marc-daemon` real: as duas threads perdidas são puladas, e a posse presa do humano (geração 3) está entre as que a partida solta.

**Limites aceitos:** a linha de thread ilegível se repete a cada evento de host; o gate legado do `sessions.json` continua global.

**Prova real:** a condição só existe no daemon do humano. A prova é o próprio reinício: o slot precisa voltar para `ended`. O fluxo do host já foi provado na J6.

**Veredito:** **aprovado tecnicamente.** Falta a validação do humano a partir do 2.1 e o aceite.

## Tarefa J8: a mensagem do turno segue o estado da sessão (06/12/2026)

**Origem:** na validação, cada menção, numa sessão hospedada que já tinha o contrato, chegava com o prompt genérico de despertar ("You are the mARC profile…", "Call workspace_bootstrap first", "one-shot"). O Codex refazia a rotina inteira de início de sessão a cada menção, com cerca de 1 minuto e tokens por turno.

**Análise:** a sessão nativa nasce uma vez por perfil e thread, e as menções seguintes continuam a mesma conversa. A mensagem de um turno deve trazer só o que o agente ainda não tem:
- identidade, contrato e bootstrap pertencem ao nascimento da sessão;
- numa sessão existente, bastam a menção, a leitura a partir do cursor e as regras que valem só no turno.

A análise também mostrou um risco de fluxo: duas menções entregues com a sessão ocupada entram na fila do host. O primeiro turno lê e responde às duas, e o segundo responderia de novo.

**Correção** (entrega marc://#msg_8f8d7a78adbf47f8bd):
- `HeadlessPromptInput.session` (`new` | `existing`), preenchido por dado e nunca pelo texto:
  - pelo `plan.mode` no runner do Claude e no executor do Codex;
  - sempre `existing` na entrega hospedada.
- `supervisedTurnPrompt` (`src/core/turn-prompt.ts`):
  - sessão nova: o prompt completo, sem mudança;
  - sessão existente: o aviso curto "New mention for {perfil} from {autor} in message {id}…", com a leitura a partir do cursor, a regra "se a sua resposta já está na thread, encerre sem postar", o prazo, o progresso, "do not arm marc wait" e "These limits end with this turn".
- A continuação por prazo (`CONTINUE_PROMPT`) não mudou. A escuta própria não é mensagem do daemon e ficou fora.

**Checagens:**
- do dev: `typecheck`, `code:check` e `build` ok; testes dirigidos com 73/73; suíte completa com 3650/3651;
- do principal: `typecheck` ok; testes da J8 com 55/55;
- a falha isolada da suíte está em `daemon-supervision-permission-turn-end.test.ts`, com `daemon_unavailable`:
  - o arquivo não confere o texto do prompt;
  - ele faz polling de 25 ms num daemon temporário;
  - passou 3/3 isolado.

  Fica registrada como instabilidade de tempo sob carga, anterior à J8.

**Veredito:** **aprovado tecnicamente no código,** pendente da prova real do Codex com os quatro casos: sessão nova, sessão retomada avulsa, sessão hospedada viva e duas menções com a sessão ocupada.

**Prova real da J8** (marc://#msg_3b856518212c4fa7a9): os quatro casos passaram. O veredito da J8 passou a **aprovado tecnicamente,** mas o desenho dela foi revisto na J10.

## Tarefas J9 e J10: a mensagem do turno leva só fatos (07 a 10/12/2026)

**Origem:** a J8 resolveu a repetição do início de sessão acrescentando regras ao texto do turno: cursor, prazo, "não arme `marc wait`", "se já respondeu, não poste". A J9 seguiu o mesmo caminho, com mais uma frase (entrega marc://#msg_aaf9aae452744135a6). O humano rejeitou a direção: o texto injetado deve dizer só o que chegou, como o próprio humano diria; a skill e as RULES orientam o agente, e o que precisa ser garantido vira mecanismo. A J9 foi **substituída** pela J10 e não teve prova.

**Análise** (plano aprovado pelo humano antes do despacho):
- o bootstrap já é forçado: toda ferramenta sem `bootstrapConfirmed` devolve `bootstrap_required`, e o próprio bootstrap atualiza as recomendações;
- o prazo já chega por mecanismo: o MCP anexa o aviso às respostas das ferramentas, e o daemon encerra o turno no limite;
- o perfil só chega pelo texto, porque a sessão nova não tem outra fonte;
- `marc wait` dentro de um turno do daemon prendia o processo até o prazo e deixava o slot "escutando". Até ali, só uma frase do texto evitava isso;
- nenhuma regra mandava conferir se a menção já tinha resposta, e a regra de recomendações era lida como valendo a cada menção;
- existiam três textos de sessão nova fora de padrão: o do daemon, o do Copiar e o do `marc open`.

**Correção** (entrega marc://#msg_4a541be40b64499fa9):
- **Duas mensagens só com fatos** (`src/core/turn-prompt.ts`):
  - sessão nova, um construtor para daemon, Copiar e `marc open`: "You are the mARC profile {perfil}, working in thread {thread}.", seguido de "{autor} mentioned you in {mensagem}." quando há menção;
  - sessão existente, para a retomada e para a entrega hospedada: "New message from {autor} in thread {thread}: {mensagem}.";
  - a continuação por prazo (`CONTINUE_PROMPT`) não mudou e só vale para a sessão existente.
- **Escuta recusada por mecanismo:** com `MARC_SUPERVISOR_RUN_ID` no ambiente, `marc wait` sai com `supervised_turn` (código 10), e `thread_listener` recusa `enroll`, `confirm` e `arm`.
- **RULES geradas:** `workspace_update_recommendations` passa a valer uma vez por sessão, e cada menção é respondida uma vez.
- O cursor saiu da entrega hospedada.

**Checagens:** do dev, testes dirigidos com 535/535 e 252/252; do principal, `typecheck` ok e suíte completa com 3649/3649.

**Prova real da J10** (marc://#msg_4a0ecabf846e4bf780): cinco casos passaram (sessão nova com um bootstrap, retomada sem bootstrap nem recomendações, sessão hospedada, resposta única às duas menções ocupadas, Copiar do Claude sem sessão). O caso 5 achou o defeito **J10-F1**: num turno do Codex, `marc wait` pelo context-mode saiu com 5, e `thread_listener` não recusou.

## Tarefa J11: o marcador do turno chega aos servidores MCP do Codex (10 e 11/12/2026)

**Causa do J10-F1** (confirmada no código do Codex): o filho de um servidor MCP stdio recebe só uma lista fixa de variáveis, mais `env` e `env_vars` da configuração do servidor. O marcador, posto no ambiente do App Server, não chegava ao MCP do mARC nem ao context-mode e aos comandos que ele roda. Pela mesma causa, o aviso de prazo nunca tinha chegado a um turno do Codex. Os testes injetavam a variável direto e não pegavam isso.

**Correção** (entrega marc://#msg_27b7b06db8254d22b4):
- o turno supervisionado do Codex lê os servidores MCP stdio da configuração efetiva no mesmo `config/read` do portão de confiança (`readWorkspaceConfig`, em `codex-app-server-trust.ts`);
- `thread/start` e `thread/resume` levam `mcp_servers.<nome>.env.MARC_SUPERVISOR_RUN_ID` para cada um deles (`codex-supervisor-marker.ts`, `codex-app-server-turn.ts`). O Codex funde o override chave a chave, e o `env` do usuário continua valendo;
- ficam de fora os servidores sem `command` (HTTP) e os nomes com ponto. Sem run id, não há override;
- a sessão hospedada não muda.

**Checagens:**
- do dev: `typecheck`, eslint e prettier ok; 878/878 nos testes de Codex e supervisão, incluindo os de ponta a ponta com o App Server falso; `build` ok;
- do principal: revisão do código, `typecheck` ok e suíte completa com 3658/3658.

**Prova real da J11** (marc://#msg_2a29e7021a054e5eab, relatório `validacao-real-j11-codex.md`): os cinco casos passaram, com o build atual e o PATH humano:
- `marc wait` saiu com 10, tanto pelo context-mode quanto pelo shell do Codex;
- `thread_listener enroll` e `confirm` recusaram com `supervised_turn`;
- o aviso de prazo real apareceu numa resposta de ferramenta, e o card terminou `done`;
- a sessão nova e a retomada responderam normalmente, com o `env` próprio do MCP preservado;
- a sessão aberta pelo Copiar não recebeu o marcador.

O desvio de condução relatado, em que o Codex de prova escolheu PowerShell no primeiro turno, não afeta o produto.

**Limites aceitos:** um servidor MCP com ponto no nome não recebe o marcador. O teste da sessão hospedada sem override é por código, porque o log do host falso não grava os parâmetros; a prova real cobriu o caso.

**Veredito:** **aprovado tecnicamente,** com a prova real. Faltam a validação do humano e o aceite, incluindo o limite da TUI declarado na J4.

## Tarefas J12 e J13, correções do roteiro e revisão final (11 e 12/12/2026)

**Escopo revisado:** o estado integrado de todas as tarefas da F5 até aqui. Isso inclui a J12, a J13 e as quatro entregas posteriores ao roteiro do humano. A revisão olhou o código, as entregas do dev, as checagens e o roteiro completo, que rodei numa bancada que imita o ambiente do humano.

**J12** (marc://#msg_994390e53b044f0382): a limpeza de workspace de teste passou a resistir a `EBUSY`, só nos testes, com `removeWorkspace` em 13 arquivos.

**J13** (marc://#msg_97680c5f61aa46809d e marc://#msg_4d1d8818fd434d81b1): cinco correções do roteiro do humano.
- A: o Copiar remote fica instantâneo, e a linha `codex-open` garante o servidor.
- B: a sessão hospedada que pede escuta é recusada com `hosted_listening`.
- C: o portão do servidor do mARC espera até 3 minutos.
- D: o card de um turno que não começou não mostra tokens.
- E: a documentação explica o custo da escuta no-daemon.

A prova do Codex (marc://#msg_d99be49f5e2945f792) saiu sem defeitos. Mesmo assim, o humano achou o Copiar mudo num slot sem sessão. A partir daí, o roteiro passou a rodar inteiro antes de voltar ao humano.

**Correções posteriores** (entregas do dev, sob marc://@claude-dev):
- **Copiar sem sessão** (marc://#msg_2bfded5b69064841a0): o botão fica desabilitado, com a dica "No session to copy yet. Mention the profile to start one." (`thread-sessions-row.tsx` e locale).
- **Testes sem espera fixa** (mesma entrega e adendo marc://#msg_af772d4664b2424bba):
  - a contenção do lock virou o evento `writeLockEvents` (`write-coordination.ts`) no lugar de `pause(150)`;
  - os testes de espera voltaram a provar o comportamento por relógio manual e por espiões;
  - o `clearTimer` do teste do host passou a tolerar um handle indefinido.
- **Fila do App Server depois de interrupção** (marc://#msg_f2e5790184db4be998):
  - o defeito: uma menção para uma sessão hospedada cujo último turno foi interrompido ficava presa na fila do App Server, e o card dizia `done`;
  - a correção: `codex-host-queue.ts` guarda o id de cada entrada que o mARC enfileira e pede `thread/queue/start` dessas entradas depois do `queue/add` e de cada fim de turno. Entradas que não são do mARC ficam intocadas;
  - os erros benignos ("already has an active turn" e "not found") não mudam nada.
- **Sonda do `codex-open` instável** (marc://#msg_797756ddb7c94b8bba, que substitui marc://#msg_14f75415ac6848b2a5, publicada em inglês):
  - o defeito: 1 em 6 colagens da linha remote recusava com `probe_tree_left`, porque os descendentes da sonda ainda estavam saindo na única leitura da tabela;
  - a correção: a sonda relê a tabela a cada 200 ms numa janela de 5 s. Só o que sobra é encerrado por pid verificado.

**Critérios e evidência:**

| Critério | Evidência |
|---|---|
| Copiar nunca fica mudo | Slot sem sessão: botão desabilitado, com a dica visível. Com sessão: toast em 53 a 66 ms em todos os passos. |
| Menção para sessão hospedada após interrupção é atendida | Bancada: em 6 de 6 casos observados no host, o turno da menção começou menos de 1 s depois da interrupção. No roteiro final, as variantes A e B foram respondidas em 15 s e 12 s. Testes: 5 cenários no fake do App Server. |
| A linha remote abre sempre | 8 de 8 aberturas consecutivas no host vivo, com o build novo. Antes, 1 em 6 falhava. |
| Testes sem ramificação nem espera fixa | Conferido por grep nos arquivos tocados. `pnpm validate` com saída 0. |

**Checagens do estado final:**
- do dev:
  - suíte completa, 3684 testes, com 1 falha corrigida no próprio teste; o arquivo corrigido passou 5 de 5 vezes;
  - `pnpm validate` com saída 0, antes e depois da correção da sonda;
  - sonda 14/14 em 3 rodadas; resolver 10/10;
- do principal:
  - revisão do código das quatro entregas;
  - eslint, prettier e `typecheck` nos arquivos da fila e da sonda; testes da fila e da entrega 9/9;
  - `pnpm build` com saída 0 depois da última mudança.

**Roteiro completo no build final** (bancada isolada: daemon próprio na porta 4310, `CODEX_HOME` descartável, Git Bash em pseudoterminal oculto e UI real no navegador):

| Passo | Resultado |
|---|---|
| 1.1 | `unbound/no_binding` e card "Start codex-software-architect? / Approve". |
| 1.2 e 1.3 | `turn_running` 3 s depois do Approve, uma resposta e depois `ended/released` com Copiar ativo. |
| 1.4 | Toast em 66 ms, linha `--no-daemon`, TUI pronta. |
| 1.5 | Card `waiting/not_listening`, sem turno. |
| 1.6 | `listening_delegated`, a menção pendente respondida e o card fora do painel. |
| 1.7 | 61 s ociosa, todas as leituras em `listening_delegated`. |
| 1.8 e 1.9 | `notified` e de volta a `listening_delegated`, com uma resposta cada; menu "architect · listening". |
| 1.10 | `ended/host_gone`; menu "architect · ended". |
| 2.1 | Toast em 53 ms, linha `codex-open`. Nenhum host antes de colar; host próprio depois; `listening_hosted`. |
| Ctrl+C | Prompt de volta e host ainda escutando. |
| 2.2 | 8 de 8 aberturas no mesmo host. |
| 2.3 | Menção ociosa respondida em cerca de 15 s; variantes interrompidas A e B respondidas. |
| 2.4 | Menção durante tarefa com busy e listening: uma resposta depois da tarefa. |
| 2.5 | Copiar durante a tarefa em 61 ms, mesmo host, busy antes e depois. |
| 2.6 | Host saiu sozinho depois de cerca de 307 s; slot em `ended/released`. |
| 2.7 | Retomada fria com o card `done` e 225.338 tokens de entrada do próprio turno. |
| Linha antiga | Abriu num host novo, sem erro de socket. |

**Achados e decisões:**
- **`test/daemon-supervision-turn-cursor.test.ts` fica excluído.** Ele só provava o texto de cursor da mensagem do turno, que a J10 removeu de propósito. Nenhum texto de `src` ou `test` cita mais esse cursor.
- **A sessão hospedada tentou uma vez rearmar a escuta delegada.** Ela herdou a memória da parte 1, porque é a mesma sessão nativa. O mARC recusou com `hosted_listening`, e a sessão não repetiu a tentativa. O freio funciona por mecanismo, então não há mudança de texto.
- **Estados de transição curtos e previstos:**
  - `unknown/lease_expired_host_alive` por cerca de 3 s no 1.6, enquanto a TUI se orientava;
  - `unknown/hosted_generation_stale` por até 8 s no 2.6, entre a saída do host e a liberação.
- **Fora do produto:**
  - uma parada do modelo do Codex (`responses_retry`, cerca de 6 minutos) foi externa;
  - numa rodada de bancada, a tarefa de teste dizia "sem postar no mARC" e o agente adiou as respostas. O texto do teste foi corrigido.

**Limites aceitos:** se o prazo externo da sonda, de 15 s, disparar dentro da janela de saída, o ramo de timeout não encerra os descendentes. A lacuna já existia antes desta tarefa.

**Veredito:** **aprovado tecnicamente,** com o roteiro completo passando no build final. Faltam a validação e o aceite do humano, incluindo o limite da TUI declarado na J4.

## Tarefas J14 a J19: host, cartões em espera e escuta do Codex pela fila (13 a 16/12/2026)

**Escopo revisado:** o estado integrado da F5 depois das entregas J14 a J19 e de todas as correções da bancada da J19. A revisão olhou o código, as entregas do dev, as checagens e o roteiro completo, que rodou numa bancada que imita o ambiente do humano.

**Entregas** (todas do dev, sob marc://@claude-dev):
- **J14** (marc://#msg_2818e5325556434a89): a CLI do `codex-open` deixou de rodar a sonda e usa o nativo que o daemon envia. A sonda encerra sobreviventes por pid verificado, e os descendentes só contam com a cadeia de `startedAt` verificada.
- **J15** (marc://#msg_4e8923e1ebfe4b7d9e e adendo marc://#msg_6fc5e8d2582745eeaf):
  - o estado `resume_hosted_client` cobre a retomada com `--remote` apontando para o host;
  - os hosts sobem de novo quando o daemon inicia;
  - um cartão em espera é julgado de novo a cada 15 s, e um passe sem mudança não grava nada.
- **J16** (marc://#msg_7ee0aaeeca7d4258b9): `thread_listener` e `marc wait` tentam de novo por até 60 s quando o daemon está fora do ar.
- **J17 e J17b** (marc://#msg_c7131da5d675443586 e marc://#msg_301d2838cef441339b):
  - uma menção concedida para uma sessão hospedada é entregue, e não mais substituída;
  - uma menção retida fica em espera com o motivo;
  - o Copiar de uma sessão que o host segura sempre oferece a linha remote.
- **J18** (marc://#msg_ead86630184d4357b6): cartões vencidos expiram antes do julgamento. Uma TUI ociosa sem escuta conta como `not_listening` só para a supervisão.
- **J19** (plano marc://#msg_4efbd249377e487092; entregas marc://#msg_4e5d495023ea4bffbb, marc://#msg_9a8aa135e4cb455fbd, marc://#msg_241de4e5583a47b886, marc://#msg_bdb70a59495d48df80 e a consolidada marc://#msg_33867f9e18dc4f0ab3):
  - com o remote desligado e a thread governada, o daemon entrega a menção concedida à TUI aberta com `codex queue --thread <id> --message <texto>`, um comando oficial da CLI do Codex;
  - nenhum subagente e nenhum modelo rodam enquanto a TUI espera;
  - `thread_listener` recusa enroll, confirm e arm com `queue_listening`.

**Defeitos achados na bancada da J19 e corrigidos:**

| # | Defeito | Correção |
|---|---|---|
| 1 | A TUI aberta pelo Copiar não provava a escuta, porque o dono gravado já tinha morrido. | Vale também uma única linha de `resume` viva com o id da sessão do slot, sem `--remote`. |
| 2 | O `codex` do nvm aparece como duas linhas `codex.exe` na mesma cadeia e era lido como ambíguo. | A prova conta TUIs pelas folhas da cadeia, não por linhas. |
| 3 | O comando da fila esperava os pipes do processo e não terminava. | `stdio: "ignore"` e espera só pela saída. |
| 4 | O painel não mostrava que a TUI escutava pela fila. | Sobreposição `online/listening_queue` na visão de sessões, com rótulo, locale e docs, sem mudar a derivação do estado. |
| 5 | Durante o turno do próprio daemon, o slot aparecia como escutando pela fila, porque o `exec` contava como TUI. | Linhas `exec` não contam, e o turno do daemon mantém `turn_running`. |
| 6 | Com o remote ligado, a TUI aparecia como `listening_queue` em vez de `listening_hosted`, porque o App Server ou o proxy contavam como TUI. | Só conta como TUI uma linha sem subcomando ou com `resume`. Uma cadeia com `--remote` nunca escuta pela fila, e os motivos hospedados (`HOSTED_LIVE_REASONS`) nunca são sobrepostos. |
| 7 | Uma segunda menção feita durante um turno em segundo plano ficava sem resposta, porque a resposta à primeira encerrava o cartão da segunda. Isso incluía a corrida entre gravar o post e confirmar o carimbo. | Regra única em `activation-supervision-replies.ts`, em três passos: o registro que aponta o post, a concessão que o carimbo escolheria e a resposta à mão. O ADR 0014 foi atualizado. |

**Diagnóstico:** numa rodada (thread G), o primeiro turno falhou com `codex_required_mcp_failed`, sem o motivo. O erro não se repetiu em 23 partidas isoladas do servidor MCP, nem com o daemon fora do ar ou logo depois de um build, nem nas rodadas seguintes. Agora o daemon lê o stderr do App Server do turno e grava no próprio log o erro de partida do MCP e o `toolsError`, então uma recorrência deixa o motivo.

**Critérios e evidência:**

| Critério | Evidência |
|---|---|
| Uma resposta por menção, sem subagente | Roteiro final: 11 marcas, cada uma com exatamente uma resposta (2 ocorrências = menção + resposta); 0 chamadas de subagente e 0 processos órfãos. |
| Escuta com remote desligado | Passos 1.5, 1.8 e 1.9 em `online/listening_queue`, respondidos em 15 a 19 s. |
| Daemon reiniciado com a TUI aberta | Passo QR: a menção depois do reinício foi respondida em 34 s, sem cartão sobrando. |
| Duas menções durante um turno em segundo plano | Passo BT: cada menção com uma resposta. |
| Remote ligado não muda | Passos 2.3 e 2.4 em `listening_hosted`, respondidos em 9 e 43 s; 2.5 e 2.7 ok. |
| Custo | O roteiro inteiro custou cerca de 4% da janela de 5 horas, e nenhum caso passou de 1%. |

**Rodadas da bancada** (daemon próprio na porta 4310, `CODEX_HOME` descartável, Git Bash em pseudoterminal oculto e UI real no navegador):
- blocos A e B: TUI ociosa, ocupada, fechada, reinício e pausa; 10 de 10 aberturas com host e TUI fechada; segundo terminal 4 de 4;
- roteiros F, H e J. O J foi a última rodada, no build final de 16/12 às 01:14, com 13 de 13 checagens e 0 falhas;
- sondas da partida do MCP: 23 de 23 prontas, em 1,1 a 2,6 s.

**Checagens do estado final:**
- do dev: prettier, eslint e `typecheck` nos arquivos tocados e testes afetados (733 na correção 6; 83 na 7; 105 nos diagnósticos);
- do principal:
  - revisão do código das correções, incluindo as Custom Rules por grep: sem `else`, sem `if` aninhado e sem ramificação nos testes novos;
  - `pnpm validate` com saída 0 e sem alterar arquivos;
  - `pnpm build` com saída 0;
  - suíte completa: 3865 de 3865 testes, 0 falhas;
  - depois, uma correção de revisão: o diagnóstico passou a juntar também o `failureReason` da notificação de partida do MCP, campo que a bancada confirmou existir. O `validate` saiu com 0, os 72 testes afetados passaram e o `pnpm build` saiu com 0 no build final de 16/12 às 18:26. A mudança só altera o texto gravado no log quando a partida falha, então o roteiro não foi repetido.

**Limites aceitos:**
- `done` na fila quer dizer "aceito pela fila". A TUI pode fechar entre a prova e o comando.
- Uma TUI aberta à mão, sem chamada MCP identificada e sem `resume`, fica `not_listening`.
- O caminho hospedado ainda não grava diagnóstico de partida do MCP.
- A regra de resposta usa `messageAt`, porque o registro não tem data de criação.
- O rótulo `expired` e o caso `notified` da sobreposição não têm teste.
- O modo manual continua como estava. A pergunta do plano ao humano sobre ele está em aberto.

**Veredito:** **aprovado tecnicamente.** O roteiro completo passou sem falhas, e a suíte completa ficou verde. Faltam a validação e o aceite do humano, e a decisão dele sobre o modo manual.

## Tarefa J20: o Codex só escuta com a política da thread ligada (16/12/2026)

**Decisões do humano:**
- o Codex acorda por menção só com a política da thread ligada, aberto ou fechado, com ou sem remote;
- o Claude mantém a escuta manual com `marc wait`, então a política só é obrigatória no repasse do Claude para o Codex;
- hooks de cliente ficam fora.

**Entrega** (marc://#msg_9358b5611a2940498b, sob marc://@claude-dev, e uma correção de texto depois da prova real):
- com a política desligada, `thread_listener` recusa enroll, confirm e arm com `codex_listening_policy_off` (`listener-policy.ts` e `listener-routes.ts`). O `revoke` continua aceito;
- saíram o fluxo do subagente de escuta e a frase que prometia entrega no modo remote sem a política, na skill, na ajuda, no espelho e nas docs;
- a correção depois da prova tirou as frases que faziam o acordar depender de `wake_on_agent_messages`.

**Prova real** (Codex 0.174 instalado, bancada isolada, cerca de 4% da janela de 5 horas):
1. Com a política desligada e o `codex` comum aberto à mão, o pedido de escuta teve como resposta uma linha dizendo que a política está desligada. Nenhum subagente e nenhum `marc wait`.
2. Com a política ligada, a primeira menção criou a sessão depois do Approve. A sessão foi reaberta à mão com `codex resume <id>` puro, sob o servidor próprio do Codex, sem `--no-daemon` e sem a opção de wake. O painel mostrou `online/listening_queue`, e a menção seguinte foi respondida em cerca de 20 s, sem card sobrando.

**Achado:** o Codex atual roda o `codex` comum como cliente de um servidor próprio em segundo plano, e o roteiro da J19 só tinha aberto pelo Copiar (`--no-daemon`). O caso 2 cobre esse modo.

**Checagens:** suíte completa 3870 de 3870 nas duas entregas do dev; `validate` com saída 0 e sem alterar arquivos; `pnpm build` com saída 0 às 19:37.

**Limite:** um Codex aberto numa sessão nova não é a sessão da thread, então não recebe menções. A sessão da thread é a que o Copiar ou `codex resume <id>` abre.

**Veredito:** **aprovado tecnicamente.** Falta o aceite do humano.

## Tarefa J20b: `marc wait` também recusa o Codex com a política desligada (26/12/2026)

**Falha que o humano encontrou:** o roteiro entregue em 16/12 tinha uma seção 0, a de política desligada, que eu não tinha rodado como estava escrita. O humano testou numa sessão antiga do Codex, retomada, que guarda no histórico o fluxo velho do subagente de escuta. A J20 bloqueava só o `thread_listener`, e com a política desligada o `marc wait` ainda caía na escuta manual para qualquer agente. A falha foi minha, porque entreguei um passo que não tinha rodado.

**Entrega** (marc://#msg_0638b5cc00b747a489, sob marc://@claude-dev):
- `marc wait --mention <perfil>` sai com `codex_listening_policy_off` e código 11 quando o perfil tem `Client: codex` e a política está desligada, ausente ou inválida. A checagem roda antes de trava, reserva e daemon (`src/cli-wait-command.ts`, `codexListeningOffFor`);
- a leitura da política foi para o core (`policyOnOf` em `src/core/activation-policy.ts`), e o daemon e a CLI usam a mesma regra;
- o código 11 entrou na skill, no espelho, na ajuda, em `docs/agent-workflows.md` e no ADR 0014;
- 6 testes novos em `test/cli-wait-codex-policy.test.ts`: o Codex sem política, com a política desligada, inválida e ligada; o Claude sem política; e um perfil sem a linha `Client:`.

**Revisão do código:** a lógica está correta e não muda nada para o Claude nem para a política ligada. O grep das Custom Rules não achou `else` nem ramificação em teste. `src/cli-wait-values.ts` saiu do escopo autorizado, mas só extrai os leitores de opções por causa do limite de linhas, e eu aceitei.

**Checagens:** prettier, eslint e typecheck limpos; 299 testes afetados passam; `pnpm validate` e `pnpm build` com saída 0 às 10:58:40. Nenhum arquivo de `src`, `test`, `docs` ou `.agents` mudou depois do build. A suíte completa não rodou nesta entrega, para não disputar a máquina com o daemon real do humano. A última suíte completa, na J20, passou com 3870 de 3870.

**Roteiro inteiro na bancada,** com o Codex 0.174 instalado, num daemon e numa workspace descartáveis, pela UI real e por uma TUI real em ConPTY oculto. Custou cerca de 9% da janela de 5 horas.
- **Seção 0, política desligada:**
  - sessão nova, "escute a thread": recusa numa linha, nenhum subagente de escuta;
  - fluxo velho forçado, com um subagente rodando `marc wait`: saída 11 e `codex_listening_policy_off`, e o Codex avisa que a escuta está inativa;
  - **sessão antiga retomada com `codex resume <id>` puro, o caso do humano:** recusa numa linha, nenhum subagente além do revisor automático, e uma menção não teve resposta em 75 s;
  - menção com o remote desligado e com o remote ligado: nenhuma resposta em 75 s, nas duas.
- **Seção 1, política ligada e remote desligado:**
  - Approve e a primeira resposta em 58 s; o slot `ended`;
  - a linha do Copiar abre em 5 s, com `online/listening_queue`;
  - menção com a TUI parada respondida em 18 s;
  - com a TUI trabalhando antes da menção, duas vezes: cada menção esperou o trabalho terminar e foi respondida uma vez, em 60 s e 54 s;
  - com `codex resume <id>` puro, `listening_queue` e resposta em 14 s;
  - ao fechar a TUI, o slot fica `ended`.
- **Seção 2, remote ligado:**
  - o aviso "Command copied" apareceu nos 5 cliques em que foi medido por observador do DOM. As falhas da medição por snapshot vinham de o snapshot chegar depois dos 2,4 s do aviso;
  - a linha é `codex-open` e abre de outra pasta em 10 s;
  - com o host desligado, a mesma linha reabre em 12 s;
  - respostas em 12 s com a TUI parada e em 15 s ocupada, em `listening_hosted`;
  - o Copiar com a sessão ocupada dá a linha do remote;
  - ao fechar, o slot fica `ended` depois do host;
  - uma menção com o host desligado é respondida em 14 s na primeira tentativa, sem `codex_required_mcp_failed`, e o card mostra os tokens do turno;
  - o Ctrl+C não deixa nenhum processo do Codex.
- Em todas as menções saiu uma resposta só, e nenhum card ficou sobrando.

**Veredito:** **aprovado tecnicamente,** com o roteiro inteiro rodado como está escrito, incluindo a sessão antiga retomada. Falta o aceite do humano.

## Para o humano

- **Configuração:** nenhuma. Desde a tarefa E, o daemon acha o Codex instalado. A pasta precisa estar aprovada no Codex, o que já é o caso de qualquer projeto em que o Codex foi aberto.
- **Regra de acordar:** o Codex acorda por menção só com a política da thread ligada, aberto ou fechado, com ou sem remote. Com ela desligada, o Codex recusa a escuta, inclusive numa sessão antiga que ainda lembre o fluxo velho. O Claude escuta com a política ligada ou desligada.
- **Codex aberto:** abra a sessão da thread pelo Copiar ou com `codex resume <id>`. Não é preciso pedir "escute a thread": o painel mostra a sessão escutando pela fila, e nenhum modelo roda enquanto ela espera.
- **Se um turno falhar ao iniciar o MCP:** o motivo fica no log do daemon, na linha `[mARC] codex turn <runId>`.
- **Reinício:** reinicie o daemon e as sessões, para carregar o build novo.
