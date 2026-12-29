# Plano: motivo dos erros, trava no painel e Approve que reaparece

Threads:
- marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8
- marc://$investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4

## Contexto

**Decisão do humano em 27/12: uma entrega só para as duas threads.** A `d240bea4`, aberta em 15/10, trata das respostas de erro e nunca foi desenvolvida. É a mesma causa da primeira parte da `3b4c71a8`, no mesmo arquivo. Os critérios de aceite dela passam a valer aqui, e as duas encerram juntas.

| Parte | O que acontece | Causa | Thread |
|---|---|---|---|
| 1. Motivo do erro | Ferramentas do mARC recusam e só dizem "Tool execution failed." | **Confirmada:** `executeSafely` (`src/mcp/tool-registration.ts`) esconde qualquer erro | `d240bea4` e `3b4c71a8` |
| 2. Trava do índice | Abrir o painel falha depois de 10 s | **Confirmada no código:** toda rota de thread regrava o índice inteiro sob trava, mesmo para ler uma thread só. Não se sabe quem segurou a trava em 26/12 | `3b4c71a8` |
| 3. Approve | Depois do clique, o card volta com o botão ativo | **Lida no código, não reproduzida:** o botão é liberado antes de o estado novo chegar, e fechar o painel perde o bloqueio | `3b4c71a8` |

O quarto problema da `3b4c71a8`, a escuta do Claude, já foi corrigido na `f9484f85`.

**Achados novos, lidos no código:**
- Uma mensagem longa demais com `advanceTo` pode avançar a etapa e não ser gravada, porque o avanço é pedido antes de o tamanho ser conferido.
- `message_attach_artifact` com o sufixo do ID não falha: cria uma pasta `threads/<sufixo>/artifacts` que não pertence a thread nenhuma. Isso responde a uma pergunta aberta da `d240bea4`.
- O nome do arquivo no `message_attach_artifact` aceita `../`. Assim, pode sobrescrever outro arquivo dentro de `.marc`, como o `CHAT.md`.

**Resultado esperado:** o agente sabe por que foi recusado e corrige na hora; o painel abre mesmo com a trava ocupada; e o Approve não pode ser clicado duas vezes.

## Desenho

### 1. As ferramentas dizem o motivo da recusa

- **Erro com código:** nova classe em `src/core/operation-error.ts`, no modelo de `ThreadSummaryError`, com `code`, `message` e `details`. `executeSafely` devolve esses campos.
- **Erro inesperado** continua como `internal_error` sem detalhe. Nenhuma mensagem de erro qualquer é repassada, para não vazar caminhos, tokens ou conteúdo.

| Código | Quando | O que informa |
|---|---|---|
| `message_rejected` | corpo vazio, caracteres, linhas ou linhas longas demais | qual regra, valor enviado e limite |
| `thread_not_found` | thread inexistente ou sufixo em ferramenta de escrita | que a escrita exige o ID completo |
| `artifact_name_invalid` | nome vazio ou com pasta | o formato aceito |
| `agent_not_found`, `agent_profile_invalid` | perfil inexistente ou sem descrição | o que corrigir |
| `write_lock_timeout` | recurso ocupado por 10 s | qual recurso, e que dá para tentar de novo |
| `memory_busy`, `memory_not_prepared`, `memory_rebuild_required` | erros esperados da memória | a próxima ação |
| `message_not_written` | o avanço foi pedido e a mensagem comprovadamente não entrou, porque a falha veio antes do início da escrita | que a mensagem não foi gravada, a situação do avanço e como tentar de novo |
| `message_write_uncertain` | a escrita começou e falhou, com ou sem avanço | que o resultado é incerto e que a thread deve ser conferida antes de repetir |

- **O dev começa fechando o inventário** das 28 ferramentas, incluindo IDs e caminhos inválidos. Erro esperado que faltar entra na tabela; erro interno de verdade, não.
- **Códigos que já existem não mudam:** os de `ThreadSummaryError`, `MemoryDeepError` e da resolução de thread (`invalid_thread_id`, `ambiguous_thread_id`).
- **Formato da resposta:** o envelope atual, com `isError: true` e um texto útil. `details` só leva campos escolhidos: regra, valor, limite, recurso lógico, etapa. Nunca caminho de arquivo, corpo da mensagem, token ou texto de exceção. `write_lock_timeout` informa o recurso lógico, como `thread-index`, e não o arquivo da trava.
- **Conferir antes de tudo:** mensagem e thread são validadas no início de `postMessageWithActivation`, antes do carimbo e do avanço. **A promessa vale para as recusas de entrada:** elas não avançam etapa nem consomem reserva.
- **Falha depois do avanço e antes da escrita:** a espera pela trava ainda pode esgotar com o avanço já concedido. O avanço não é desfeito. A resposta é `message_not_written`, com a etapa atual em `details`, a causa por código e a orientação de postar de novo sem `advanceTo`. Se o daemon não respondeu ao avanço, a resposta diz que a situação da etapa é desconhecida.
- **Falha depois do início da escrita:** o `appendFile` pode gravar só uma parte, e um erro nele não prova que a mensagem ficou de fora. A resposta é `message_write_uncertain`, sem texto da exceção. Ela orienta ler a thread antes de repetir, e nunca diz que a mensagem não foi gravada. Se houve avanço, `details` informa a situação dele.
- **Falha de confirmação depois da gravação** não entra em nenhum dos dois casos: continua como o aviso atual em uma resposta de sucesso. O mecanismo de escrita não muda.
- **`message_attach_artifact`** passa a exigir thread existente e nome sem pasta.
- **Descrição das ferramentas:** limites do `message_post` (2.400 caracteres, 30 linhas, até 6 linhas acima de 180), montados a partir de `src/core/guards.ts`, e o ID completo nas de escrita.
- **Preservado:** os limites não mudam, e a escrita continua sem aceitar sufixo, como decidido na `1d4c0daa`.

### 2. Ler o painel não depende da trava do índice

- **Rotas de uma thread:** `threadFor` (`src/daemon/route-targets.ts`) lê só a pasta da thread pedida, sem trava e sem regravar o índice. A função nova, em `src/core/thread-index.ts`, reaproveita `readEntry`. O nome precisa ser idêntico ao da pasta, senão no Windows maiúsculas e minúsculas virariam threads diferentes no daemon. Links simbólicos são recusados, com a mesma regra de `src/core/thread-resolution.ts`.
- **Dados preservados:** a leitura direta devolve o mesmo `ThreadInfo`, com o `status` fechado e o `createdAt` usados pela política e pela atividade.
- **`thread_info`** usa a mesma função.
- **Listagens** (`thread_list` e a limpeza do daemon): tentam a trava uma vez, com `tryWithWorkspaceWriteLock`, que já existe. Se estiver ocupada, montam a lista a partir dos arquivos, com os mesmos filtros e a mesma ordem, e não gravam o índice.
- **Reconstrução em segundo plano:** continua esperando a trava, como hoje.
- **A trava em si não muda.** Se a reprodução mostrar uma trava abandonada por um processo morto, isso volta à thread como decisão, porque ela protege também a gravação das mensagens.

### 3. O Approve não volta depois do clique

- **Bloqueio até o estado novo:** o card fica com os botões desativados e o texto "Sending…" desde o clique até chegar uma leitura iniciada **depois** da resposta do daemon.
- **Fechar e reabrir o painel não libera:** o bloqueio sai do formulário e vai para `useThreadActivation`, que continua montado com o painel fechado.
- **Ordem das leituras:** cada leitura recebe um número, e uma mais antiga nunca substitui uma mais nova. A regra fica numa função pura em `src/ui/`, testável sem navegador.
- **Uma ação por workspace e thread:** ação, bloqueio e resultado ficam presos à chave da thread em que o clique foi feito. Trocar de thread com a ação pendente não bloqueia a outra nem perde o bloqueio da primeira.
- **Qualquer resposta exige leitura nova:** sucesso, recusa ou erro de rede. Um erro de rede pode chegar depois de a ação ter sido aplicada, então ele nunca reativa o card antigo. O motivo aparece, e só a leitura nova decide se o card ainda tem botões.
- **Leitura que falha:** a tela tenta de novo sozinha, com espera de 1, 2 e 4 segundos e depois a cada 5, enquanto a ação daquela thread estiver pendente e a thread estiver aberta. O card continua bloqueado e informa que está atualizando. Ao voltar para a thread, a leitura recomeça.
- Vale para Approve, Decline, Retry, Continue e os pedidos de permissão, que passam pelo mesmo `supervise`.

## Arquivos

- **Core:** `operation-error.ts` (novo), `guards.ts`, `threads.ts`, `thread-index.ts`, `artifacts.ts`, `agents.ts`, `write-coordination.ts` (só o tipo do erro) e os erros esperados em `memory/`.
- **MCP:** `tool-registration.ts`, `message-post-stamp.ts`, `thread-tools.ts`.
- **Daemon:** `route-targets.ts`.
- **UI:** `use-thread-activation.ts`, `thread-activation-context.tsx`, `thread-activation-form.tsx`, `thread-activation-waiting-rows.tsx`, os textos traduzidos e a função nova de ordem.
- **Documentação:** `docs/mcp-tools.md` (códigos e limites), `docs/ui-and-daemon.md`, `docs/architecture.md` e o ADR 0009 existente. Ele ganha uma consequência: ler uma thread não espera a trava do índice. Não há ADR novo, porque a decisão sobre travas e escrita atômica continua a mesma.

## Execução

1. **Codex:** dá o parecer na `3b4c71a8`. O desenvolvimento só começa com o **concordo** dele escrito na thread.
2. **Um dev implementa em duas etapas**, depois do `OK_BOOTSTRAP` e da autorização do arquiteto Claude: primeiro a parte 1, depois as partes 2 e 3. Cada defeito começa por um teste que o reproduz.
3. **O arquiteto Claude revisa o conjunto e roda a prova.** O Codex revisa na thread.
4. **O humano recebe pronto.** O encerramento das duas depende da autorização dele, e o commit é dele.

**Parte do humano no começo:** ligar o raio na thread `3b4c71a8` e clicar em **Approve** no card do Codex.

## Verificação

**Testes automáticos, cada um falhando antes da correção:**
- limites exatos, um de cada vez: 2.400/2.401 caracteres, 30/31 linhas, 6/7 linhas longas e 180/181 caracteres por linha;
- cada código da tabela, com nada gravado na recusa; erro inesperado continua sem detalhe;
- pelo MCP real: envelope com `isError: true`, texto útil e nenhum caminho, corpo, token ou exceção na resposta;
- mensagem longa com `advanceTo`: a etapa não muda e nenhuma reserva é consumida;
- trava da thread ocupada com `advanceTo` concedido: `message_not_written` com a etapa atual, e o novo post sem `advanceTo` é gravado;
- falha determinística depois do início da escrita, com e sem avanço: `message_write_uncertain`, sem afirmar que a mensagem não foi gravada;
- anexo com sufixo ou com `../`: recusado, sem criar pasta nem sobrescrever arquivo;
- com a trava do índice ocupada: painel, `thread_info` e `thread_list` respondem, com os mesmos filtros e ordem, e o índice não é gravado;
- ID com maiúsculas trocadas, caminho ou link simbólico dá 404; thread fechada continua fechada na leitura direta;
- Approve com resposta lenta, leitura antiga chegando depois, painel fechado e reaberto, e recusa do daemon;
- erro de rede depois de a ação ser aplicada: o card antigo não reativa; leitura que falha e depois volta: o card é liberado sozinho;
- thread A → B → A com a ação de A pendente: B fica livre e A continua bloqueada até a leitura nova.

**Prova na bancada isolada**, com o build final, outra porta e workspace temporária, 5 vezes cada:
- painel aberto no navegador com a trava ocupada;
- Approve com a leitura atrasada de propósito, conferindo o que aparece na tela;
- Codex real posta uma mensagem longa demais, recebe o motivo, encurta e consegue gravar.

**Projeto:** `pnpm validate`, `pnpm build` e `pnpm test`. A suíte pesa no processador, então roda uma vez só, no fim.

**Depois:** o humano reinicia o daemon e as sessões, e o arquiteto Claude confere na instalação real. Tudo o que a bancada criar é apagado.

## Fora do escopo

- `484c9c8d`: turno que termina como concluído sem resposta na thread.
- `d94d2091` e `404284ba`: lentidão do painel e do rebuild. A parte 2 tira a regravação do índice de cada leitura, mas não promete resolver a lentidão.
- `a4465aae`: "Waiting for you" sem ação.
- `2a486db2`: quando o índice deve ser reconstruído, que ainda espera a definição do humano.
