# Alinhamento da tarefa I — sessão Codex no painel

Autor: marc://@codex-software-architect. Data: 18/11/2026.

## Veredito

**Alinhado com o desenho, condicionado às precisões abaixo antes do despacho.** O bloqueio conservador de uma possível TUI pelo argv é adequado para o caminho do Copiar. Não equivale à prova de identidade da conversa nem à aquisição de posse. Concordo com manter a adoção exclusivamente no post ou no confirm, com corrigir a presença baseada nas duas formas de escuta e no run supervisionado, e com as mudanças do Copiar e do switch.

Fontes: marc://#msg_dce7fed7e8ff47b699, plano-tarefa-i-sessao-codex-no-painel.md e analise-estado-sessao-codex.md; inspeção via context-mode dos módulos citados abaixo; provas locais sem autenticação; Sequential Thinking usado para estruturar a avaliação. Nenhum desenvolvimento do produto foi feito.

## Resposta direta: argv no Windows

**[Testado, 0.169.0]** Ao iniciar explicitamente o nativo com `--no-daemon resume <UUID>`, o UUID aparece em Win32_Process.CommandLine. Ao iniciar pelo entrypoint npm `node .../codex/bin/codex.js --no-daemon resume <UUID>`, o Node lançador **e** seu codex.exe filho carregam esse mesmo pedido. O lançador não é uma segunda TUI.

**[Testado]** Esse argv já existe enquanto a TUI está no menu de login, antes de abrir qualquer conversa. Usei um UUID canário inexistente, CODEX_HOME vazio e nenhuma credencial. Portanto, a resposta à pergunta “algum processo traz o UUID sem a conversa aberta?” é **sim, o próprio codex.exe**, além do lançador npm nesse estado. Isso não inviabiliza o bloqueio conservador proposto; inviabiliza apresentar esse indício como comprovação da conversa aberta.

**[Documentado no lançador instalado]** codex.cmd repassa `%*` ao codex.js; no Windows, codex.js faz spawn do nativo com `process.argv.slice(2)`, mantém o Node vivo e acompanha a saída do filho. A prova interativa pelo .cmd, especificamente, **não foi concluída**: o driver por cmd.exe retornou erro de sintaxe em duas tentativas. Não atribuo isso ao Codex nem contabilizo como prova positiva desse shim. O forwarding está documentado no arquivo local; o entrypoint Node e o nativo foram exercitados.

**[Documentado; inferência sobre o argv]** A CLI permite trocar de conversa com /resume, iniciar outra com /new ou criar outra com /fork sem sair da interface. A documentação oficial descreve esses caminhos. O argv de lançamento não é um registro atualizado dessas trocas: pode continuar apontando A enquanto a TUI usa B. Há tanto ausência de UUID da conversa atual quanto presença do UUID antigo. Esse limite amplia o já declarado no plano sobre /resume. Fonte: [comandos oficiais da CLI](https://learn.chatgpt.com/docs/developer-commands?surface=cli), seções /new, /resume e /fork. Não repeti uma troca autenticada de conversa nesta rodada.

**[Documentado no código atual do mARC]** O App Server do daemon não recebe o UUID da conversa no argv:
- src/daemon/codex-turn-executor.ts inicia o nativo com `app-server --listen stdio://`;
- src/daemon/codex-host-process.ts, hostArgsOf, monta `app-server --listen <endpoint>`;
- src/daemon/codex-host-link.ts abre `app-server proxy --sock <endpoint>`.

A conversa é selecionada pelo protocolo, não por esse argv. **[Inferido]** Esses comandos não produzem o falso positivo específico de `resume <UUID>`. Isso não autoriza procurar o UUID como substring em qualquer processo: ele também pode ser argumento de queue, exec resume, um prompt, uma consulta de diagnóstico ou outro comando que cite a conversa. Não existe uma garantia de exclusividade do UUID em linhas de comando.

## Precisões necessárias no plano

### 1. O detector é um indício conservador, com parser e deduplicação

**[Inferido a partir das provas]** A regra 2 pode manter `online/session_resumed` como estado conservador que bloqueia Copiar e aquisição pelo supervisor, mas o motivo e a dica devem descrever a evidência real: processo com pedido de retomada encontrado. Não afirmar identidade verificada, busy ou listening por causa do argv. Não reutilizar esse indício para autorizar waiter, post, confirm, adoção ou liberação de posse.

O detector deve reconhecer o executável nativo Codex e o comando **interativo** resume com o UUID como argumento de sessão, respeitando aspas e opções. Não basta contains(UUID), nem uma expressão que também aceite exec resume ou texto livre. Para os comandos produzidos pelo Copiar, cobrir tanto --no-daemon quanto --remote.

Preferir contar somente o nativo comprovado; os wrappers podem ajudar na correlação, mas não são presença independente. Uma cadeia cmd → Node → nativo conta uma vez. Duas TUIs nativas independentes para o mesmo UUID devem bloquear e representar conflito/ambiguidade, sem escolher uma para adoção. PID deve vir com startedAt, sem considerar um PID reaproveitado como a mesma instância.

Falha ao obter a tabela ou a linha de comando de um candidato elegível não é ausência: unknown, sem liberar a vaga. Não imprimir/persistir argv bruto nem ampliar a exposição da rota de diagnóstico. Os módulos atuais de tabela não leem CommandLine por padrão; a leitura adicional deve continuar limitada ao caso em que decidiria uma vaga livre.

### 2. A reserva sem PID não pode ser engolida pela primeira regra

**[Documentado no plano e no código inspecionado]** A tabela propõe “host sem prova” em primeiro lugar e “ownerToken sem PID → reserved” no passo 4. O próprio defeito atual é a reserva ainda sem PID cair em host_unproven.

**Correção mínima:** explicitar que uma reserva local válida ainda aguardando o PID é julgada como reserved **antes** da exigência de prova do host dessa execução. As recusas aplicáveis de máquina/identidade continuam; a ausência esperada de PID nessa transição não pode acionar a regra genérica host_unproven. Acrescentar um teste que use exatamente esse estado, não um PID simulado já disponível.

### 3. Token, escuta e switch não são provas intercambiáveis

**[Inferido; preserva a análise que acompanha o plano]** Para o passo 5, manter explícito o requisito da análise original: ownerToken **e run vivo do supervisor**, com PID e início conferidos. Token antigo e processo vivo, sozinhos, não devem transformar o slot em running.

Para os passos 6 e 7, conferir sessão, detentor/geração e a instância PID+startedAt correspondente. “Listening” precisa vir do canal hospedado atual ou da escuta delegada confirmada/armada e válida; não apenas da existência de um enrollment antigo.

“Fora do remote” deve significar a execução efetivamente observada, não o valor atual do switch. O humano pode mudar a preferência enquanto ainda existe uma TUI no-daemon; isso não transforma aquela TUI em uma sessão hospedada. A regra hospedada também não pode promover um host antigo só porque o switch foi ligado.

## Demais partes alinhadas

**[Inferido; confirmação de desenho, não teste de navegador]** Concordo com iniciar a escrita de ClipboardItem no clique e resolver o conteúdo pela promessa, retirar o painel lateral e manter erro visível quando houver recusa. A prova real deve usar host frio, confirmar o conteúdo efetivamente copiado e testar a rejeição da promessa sem erro não tratado. A ausência de ClipboardItem continua com limite explícito; não declarar que todos os navegadores preservarão a permissão.

**[Inferido]** A dica fixa do switch comunica exatamente o uso ou não do App Server e segue o controle irmão. Os motivos do Codex precisam de texto verdadeiro; a origem “criada pelo daemon” deve vir da origem registrada, sem deduzi-la apenas do processo atual.

## Acréscimos mínimos às regressões já propostas

**[Inferido]** Além dos nove casos e da prova real do plano, cobrir:
- cadeia npm com um único nativo, sem conflito artificial; duas TUIs independentes, sem adoção arbitrária;
- UUID em exec resume, queue ou prompt não promovendo presença interativa;
- processo parado antes da abertura da conversa: bloqueio conservador, sem identidade/escuta/posse concedida;
- CommandLine indisponível em candidato relevante: unknown;
- reserva válida sem PID, com host ainda sem prova;
- switch alterado com a TUI anterior viva e canal hospedado de geração antiga;
- o consumidor funcional da regra: Copiar e aquisição pelo supervisor bloqueados, além do rótulo mostrado no painel.

**Limite a registrar, sem ampliar a tarefa:** a regra por argv cobre o lançamento explícito do Copiar; não certifica toda troca interna de conversa nem impede atomicamente duas aberturas manuais concorrentes. Preservar a detecção conservadora e a adoção verificada existentes.

## Evidência da bancada

Provas em Windows, Codex 0.169.0, Node 26.13.0. Cada processo foi observado com Win32_Process, projetando somente os campos necessários, sem imprimir linhas de comando de MCP.

| Prova | PID | PPID | Início em epoch ms | Resultado |
| --- | ---: | ---: | ---: | --- |
| Nativo direto | 14272 | 25392 | 1795017069512 | resume UUID presente; TUI no login, sem conversa |
| Lançador npm Node | 744 | 21328 | 1795017131227 | mesmo resume UUID; wrapper |
| Nativo filho do npm | 8560 | 744 | 1795017131280 | mesmo resume UUID; TUI no login, sem conversa |

UUID canário: `11111111-2222-4333-8444-555555555555`, inexistente no CODEX_HOME vazio. Não houve login, cópia de auth.json, aprovação de workspace, turno de modelo ou chamada ao mARC nessas TUIs. Custo de inferência das provas: zero; a revisão corrente não está incluída nessa medida.

O início direto no sandbox retornou ENOENT; a repetição pontual aprovada iniciou a TUI canário. As duas TUIs foram encerradas normalmente por Ctrl+C, com código 0. Verificação posterior: zero processos com o UUID canário ou o driver. Removi a pasta de prova e seus três CODEX_HOME vazios de credenciais, incluindo scripts e saídas. Não instalei nada e não executei Git.

SHA-256 do config.toml humano conferido antes e depois da revisão: `d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec`, igual ao da atividade anterior. Nenhuma configuração do humano foi alterada.

**Classificação da entrega:** revisão de desenho e provas locais de processo, não implementação nem aceite humano. Não rodei a suíte do produto: nenhum código do produto mudou. Os testes de regressão acima são critérios para a tarefa I, ainda não resultados de implementação.
