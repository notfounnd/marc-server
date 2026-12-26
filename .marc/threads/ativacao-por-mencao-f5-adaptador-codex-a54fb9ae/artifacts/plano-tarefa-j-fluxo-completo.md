# F5, tarefa J: o fluxo completo do Codex numa correção só

Autor: marc://@claude-software-architect. Data: 02/12/2026.

## Resumo

O humano parou a validação depois de achar os defeitos um por um. Esta tarefa corrige numa entrega só tudo o que o ensaio completo do Codex encontrou (marc://#msg_0d08c1f30ea848eeb7, `lista-defeitos-ensaio-fluxo-humano.md`) e o que a minha revisão do código achou. Depois dela, o Codex repete o ensaio inteiro do humano, e o humano só volta a validar se o ensaio terminar sem defeito.

| # | Defeito | Origem |
| --- | --- | --- |
| J1 | Sondagem do shim do nvm aponta `CODEX_HOME` para uma subpasta que não existe e mostra "Codex CLI not found". **Bloqueia o primeiro Approve.** | Ensaio, D1 |
| J2 | Codex aberto gera o card "session could not be verified". | Ensaio D2 e validação |
| J3 | "idle, no recent call" em laranja durante o despertar. | Ensaio D3 e validação |
| J4 | `thread_read` recusa a referência `marc://$slug` que o próprio texto do turno fornece. | Ensaio D4 e validação |
| J5 | Copiar de uma sessão hospedada viva bloqueado na tela ("Session already open"). **Bloqueia o passo.** | Ensaio D5 e validação |
| J6 | Sessão hospedada trabalhando aparece só como "listening", sem "busy". | Ensaio, D6 |
| J7 | Limites do texto do turno herdados na retomada. O revisor automático bloqueou a escuta na validação humana. | Validação e revisão |
| J8 | A implementação depende da versão do Codex e do App Server. | Decisão do humano |

## Desenho

**J1, sondagem** (`src/daemon/codex-opaque-probe.ts:100`, `src/daemon/codex-resolver.ts:165`):
- a sondagem cria a própria `CODEX_HOME` descartável antes de iniciar e a remove no fim;
- o motivo real da falha chega ao card. "CLI not found" só aparece quando nenhum executável foi achado;
- regressão: o shim do nvm resolvido pelo PATH do Git Bash leva ao nativo, e o primeiro Approve inicia o turno.

**J2, card de um Codex aberto** (`src/daemon/supervision-facts.ts:97`, `src/core/activation-supervision.ts`, `isBarred` e `barredReasonOf`):
- um fato novo para a barreira, "ocupante comprovado", fica separado do `identityVerified`. Ele vale para `owner_listed` e para os motivos Codex de sessão aberta: `resume_process_found`, `identified_call_fresh`, `turn_running`, `listening_delegated`, `listening_hosted` e `hosted_idle`;
- com isso, um Codex aberto sem escuta cai em `not_listening` ("is open but not listening"), e um turno em andamento cai em `busy`;
- nada passa a iniciar, porque o `freeStep` continua só com `unbound` e `ended`;
- o `identityVerified` do avanço de estágio não muda.

**J3, transição do despertar:**
- quando a espera delegada da geração atual entrega uma menção, a sessão continua `online`, com o motivo `notified` e `busy`, até a próxima chamada identificada do principal ou até o fim da janela de tratamento da reserva;
- o dev localiza a fonte. Ela pode ser o registro da reserva concedida ou a delegação recém-consumida;
- uma sessão sem essa entrega continua com as regras de hoje.

**J4, referências no `thread_read`** (`src/core/thread-resolution.ts`):
- as ferramentas de thread aceitam `marc://$<id>`, `$<id>`, o id completo e o sufixo, normalizados num único ponto;
- o texto do turno continua mostrando a referência, e as ferramentas passam a aceitá-la.

**J5, Copiar remote na tela** (`src/ui/thread-sessions-row.tsx:19,214`, `copyBlockOf`):
- com `copyRemote === true`, o bloqueio por estado não se aplica.

**J6, hospedado ocupado** (`src/core/session-state-codex.ts`, `hostedOutcomeOf`):
- o controlador do host já sabe quando um turno começa e termina (`codex-host-controller.ts`, `turnStarted`/`turnEnded`);
- a fonte hospedada passa a informar o turno ativo, e o estado fica `online` e `busy`, com o "listening" mantido.

**J7, texto do turno** (`src/core/turn-prompt.ts`):
- cada limite diz que vale só para o turno do daemon: "This daemon turn is one-shot: do not arm marc wait during it, and stop before <prazo>. If the human later resumes this session, these limits no longer apply: follow the human.";
- o mesmo vale para o texto da entrega hospedada, se for o mesmo.

**J8, versão:**
- saem os bloqueios por versão mínima no turno (`codex-turn-executor.ts:123`) e no início do host (`codex-host-launch.ts:70`). A capacidade decide: um método que não existe devolve o erro legível que já existe (`codex-app-server-turn.ts:91,311`);
- sai a versão dos textos de orientação (`helper-listening-text.ts:13`, `marc-ops-skill.ts:117`) e da documentação;
- **o host segue o executável instalado:** na próxima vez que for usado, sem TUI conectada e sem turno, o host reinicia se o executável resolvido mudou. Isso é decidido pelo caminho e pela identidade do arquivo (tamanho e data), nunca pela versão.

## Regressões mínimas

Cada item ganha uma regressão do consumidor funcional, não só do rótulo:
- J1: shim, PATH e Approve;
- J2: card `not_listening` e `busy` para um Codex aberto, sem início de turno;
- J3: `notified` depois da entrega e volta ao normal depois da chamada;
- J4: as quatro formas de referência;
- J5: botão habilitado com `copyRemote`;
- J6: `busy` durante o turno hospedado;
- J7: texto com o escopo do turno;
- J8: um Codex sem versão conhecida inicia o turno e o host. O host reinicia depois de o executável mudar e não reinicia com cliente conectado.

## Prova

**Ensaio final pelo Codex:**
- o mesmo roteiro do ensaio anterior, com as duas seções;
- o PATH humano também no daemon, que é a condição em que o J1 falhou;
- pedidos simples;
- captura do menu e do painel em cada passo;
- uma lista de defeitos, que precisa sair vazia.

Só depois o humano valida.

## Pergunta ao Codex

Algum ajuste no desenho, em especial a fonte do J3 e a reinicialização do host no J8?

## Revisão 1 (02/12/2026): ajustes do Codex, todos aceitos

Fonte: marc://#msg_8fd92ada5fcd4779ab, com o anexo `alinhamento-tarefa-j-fluxo-completo-codex.md`. Conferi no código as dependências citadas: `probeCodexExecutable` (`codex-executable.ts:29-39`), `ensure` (`codex-host-registry.ts:165-176`) e `remoteCopyAllowed` (`session-launch.ts:153-161`). Os itens abaixo substituem o desenho original onde divergem.

**J3, fonte e prazo fechados:**
- **Fonte:** um marco de encaminhamento delegado, gravado na mesma atualização atômica que concede a reserva (`reserveIn`), só quando a identidade delegada foi verificada e a escuta estrita conferida. O booleano histórico `granted` e a delegação de 24 h não servem de fonte.
- **Vínculo:** o marco guarda o slot, a sessão principal, a geração do vínculo, o host com PID e início, a mensagem e o run. Uma concessão comum, outro detentor ou outra geração não o produz.
- **Prazo:** 120 s a partir do encaminhamento. Repetir o mesmo run é idempotente e não renova o prazo. O marco não cria débito nem autorização.
- **Consumo:** só a chamada identificada do principal correspondente encerra o marco, na mesma atualização que registra a presença dessa chamada, sem lacuna entre as duas. Uma chamada ou heartbeat do auxiliar não o encerra.
- **Invalidação:** revogação, troca de geração, release, morte do host, conflito, tabela indisponível ou expiração. As provas negativas e a falha fechada continuam antes desse estado.
- **Significado:** `online`, motivo `notified`, `busy` = encaminhamento autorizado em curso. Não confirma que o modelo recebeu o aviso, e não concede identidade, escuta, posse nem avanço de estágio.
- **Integração com J2:** `notified` entra na classificação de ocupante comprovado. Sem isso, `barredSlotStep` vem antes de `busyStep` e volta a dar `identity_unverified` durante o despertar.

**J8, versão e troca do host fechadas:**
- **Versão é metadado opcional:** `probeCodexExecutable` deixa de recusar o executável quando `--version` não responde ou responde num formato desconhecido; a versão vai só para o diagnóstico. Saem os pisos dos dois consumidores.
- **Erros pela causa real:** falha de execução, de transporte, de negociação ou capacidade ausente têm erro próprio. O antigo `version_unsupported` passa a nomear o método ou a capacidade que faltou, sem atribuir a causa à versão. Os portões de confiança, sandbox e aprovação não mudam.
- **Troca do host:**
  1. a resolução e a assinatura do executável (caminho canônico, tamanho e data) também são conferidas no caminho de reutilização de um host pronto, com a descoberta automática que já existe, sem variável, versão nem escolha manual;
  2. a troca espera enquanto houver qualquer uma das cinco condições de uso (conexões, turnos, fila, aprovações e reservas pendentes) em qualquer sessão hospedada da workspace. Uma leitura indisponível não prova ociosidade, e o host atual continua atendendo;
  3. conferência, decisão e transição são serializadas com os outros usos, inícios e paradas da mesma entrada, e o uso é reconferido antes de parar. Dois pedidos simultâneos não reiniciam duas vezes, e um uso novo não entra pelo retorno antecipado de "pronto" durante a decisão;
  4. o substituto é resolvido antes de descartar o host saudável. Falha de resolução não autoriza parar o anterior. Falha do substituto depois da parada aparece como falha real, sem geração pronta nem sessão online fictícia;
  5. só para o processo possuído pelo mARC, por identidade conferida. Os IDs nativos das conversas são preservados, só os donos da geração antiga são liberados, e um callback atrasado não libera o dono novo. Nada mexe no daemon compartilhado do Codex nem nos processos do humano.
- **Limite declarado:** a assinatura por metadados não prova igualdade de conteúdo. Uma substituição que preserve caminho, tamanho e data não é distinguida.

**J6:** o `busy` vale para a sessão nativa correspondente, pelo `nativeSessionId` dos eventos do controlador, nunca pelo total de turnos da workspace. Os motivos `listening_hosted` e `hosted_idle` ficam como estão, e só o fato `busy` é acrescentado. Assim o `remoteCopyAllowed` continua liberando a cópia, e o J6 não recoloca o defeito do J5.

**J4:** a referência válida é normalizada antes dos controles do ID resultante. Continuam rejeitados traversal, separadores residuais e referências de outro tipo.

**J5:** a UI honra `copyRemote === true` e mantém os bloqueios de cliente e de ID pendente. O daemon reconfere o estado no clique: o flag não é autorização permanente.

**J7:** o escopo do turno do daemon vale também para as entregas hospedadas e para a continuação por timeout, quando houver. As regras gerais da workspace continuam valendo na retomada humana. Isso corrige a instrução e não garante aprovação automática de comandos.

**Regressões acrescentadas:**
- J3: encaminhamento delegado válido; grant histórico sem encaminhamento novo; replay sem prolongar o prazo; chamada do auxiliar e do principal; expiração sem chamada; geração trocada, host morto e conflito; segunda menção durante a transição classificada como ocupada, sem iniciar outra sessão;
- J6: duas sessões hospedadas, só uma ocupada; cópia remote liberada com a sessão ocupada;
- J8: executável sem `--version` legível inicia turno e host; troca de caminho; substituição no mesmo caminho; assinatura igual sem reinício; dois usos concorrentes; uso que chega durante a decisão; cada um dos cinco impedimentos; falha de leitura; falha do substituto; posse e IDs preservados entre gerações.

**Aceite:** o ensaio final usa linguagem simples, sem instrução especial de escuta, com os dois painéis capturados por passo e o PATH humano nos dois lados. Uma continuação diagnóstica não conta como passo aprovado.
