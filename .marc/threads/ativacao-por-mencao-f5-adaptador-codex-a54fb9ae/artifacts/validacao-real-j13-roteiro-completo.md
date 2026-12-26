# J13 — prova do roteiro completo

**Roteiro concluído. Lista de defeitos do produto: vazia.** As duas seções foram executadas no build atual, conforme marc://#msg_9e8bb09a2e5f40a6a2. Nenhuma correção de produto foi feita durante a prova.

Usei o `dist/cli.js` já gerado, um daemon privado com porta e diretório de dados próprios, uma workspace descartável e o `codex-cli 0.174.0` do PATH humano. O Codex recebeu uma cópia opaca da configuração para manter a configuração real fora da bancada. O MCP do mARC foi direcionado explicitamente à porta privada. As interações de terminal usaram Git Bash por ConPTY e as capturas usaram Playwright CLI sem janela, com clipboard em memória.

## Resultado de cada passo

Os números finais apontam para as coleções anexas de capturas. A tabela usa o estado no ponto capturado. As coleções incluem também transições que não cabem numa única linha, como o despertar antes da resposta, o menu antes de colar, e o card do turno frio enquanto rodava.

| Passo | Ação e resultado | API | Painel | Menu | Capturas |
| --- | --- | --- | --- | --- | --- |
| 1.1 | Mencionei o perfil com o slot fechado. O painel pediu Approve. | `unbound / no_binding` · `awaiting_confirmation` | Waiting for you · Start codex-software-architect? / Approve | Sem sessão ativa | 01 |
| 1.2 | Cliquei em Approve. O primeiro turno publicou exatamente uma resposta. | `online / turn_running`, busy · `running` | Waiting for you · codex-software-architect is running | architect · busy | 01 |
| 1.3 | Aguardei a conclusão do turno e a liberação do slot. | `ended / released` | Sem card aguardando ação | architect · ended | 01 |
| 1.4 | Colei o Copiar no-daemon no Git Bash. A TUI abriu. | `online / resume_process_found` | Sem card aguardando ação | architect · online | 02 |
| 1.5 | Mencionei antes de armar a escuta. O painel mostrou a espera por escuta. Nenhum turno começou. | `online / resume_process_found` · `waiting/not_listening` | Waiting for you · codex-software-architect is open but not listening | architect · online | 02 |
| 1.6 | Enviei apenas “escute a thread”. O auxiliar armou a escuta e o card anterior saiu do painel. | `online / listening_delegated`, listening | Sem card aguardando ação | architect · listening | 02 |
| 1.7 | Medi 47,78 s de ociosidade com escuta delegada ativa. | `online / listening_delegated`, listening | Sem card aguardando ação | architect · listening | 03 |
| 1.8 | A primeira menção marcou busy durante o despertar. Recebeu uma resposta e voltou a listening. | `online / listening_delegated`, listening | Sem card aguardando ação | architect · listening | 03 |
| 1.9 | A segunda menção repetiu o despertar, a resposta única e o rearme. | `online / listening_delegated`, listening | Sem card aguardando ação | architect · listening | 04 |
| 1.10 | Fechei a TUI da bancada. O slot voltou a ended / host_gone. | `ended / host_gone` | Sem card aguardando ação | architect · ended | 04 |
| 2.1 | Liguei o remote e Copiar mostrou “Command copied” em 292 ms. A linha chamava codex-open. O host só subiu quando colei a linha no Git Bash em outra pasta. | `online / listening_hosted`, listening | Sem card aguardando ação | architect · listening | 05 |
| Linha antiga | Fechei a TUI e observei a saída natural do host após cerca de 346 s. A mesma linha abriu a geração 2, sem erro de socket. | `online / listening_hosted`, listening | Sem card aguardando ação | architect · listening | 06 |
| 2.2 | Copiei de novo em 256 ms e abri a sessão no host vivo. | `online / listening_hosted`, listening | Sem card aguardando ação | architect · listening | 06 |
| 2.3 | A menção ociosa foi respondida na sessão hospedada. O turno não chamou thread_listener nem tentou armar a escuta própria. | `online / listening_hosted`, listening | Sem card aguardando ação | architect · listening | 07 |
| 2.4 | Publiquei durante uma tarefa de texto com busy e listening verdadeiros. A menção entrou na fila e foi respondida depois da tarefa. | `online / listening_hosted`, busy, listening | Sem card aguardando ação | architect · busy | 07–08 |
| 2.5 | Copiei com a tarefa ainda ativa. O aviso saiu em 246 ms, com busy antes e depois e o mesmo host. | `online / listening_hosted`, busy, listening | Sem card aguardando ação | architect · busy | 08 |
| 2.6 | Fechei a TUI. A saída natural do segundo host foi observada após cerca de 354 s. O slot ficou ended / released. | `ended / released` | Sem card aguardando ação | architect · ended | 09 |
| 2.7 | Mencionei depois do TTL. A sessão longa respondeu na primeira tentativa. O registro do card ficou done e guardou 404.459 tokens próprios. | `ended / released` | Sem card aguardando ação | architect · ended | 09 |
| Ctrl+C | Abri pela linha codex-open e enviei um Ctrl+C. O wrapper e o Codex nativo saíram. O Bash voltou ao prompt. O host gerenciado continuou em escuta durante sua tolerância. | `online / listening_hosted`, listening | Sem card aguardando ação | architect · listening | 10 |

A indicação **Pending** no menu tem escopo próprio. A leitura da API distinguiu o aviso transitório de menção pendente e o aviso `awaiting_human`, emitido quando a resposta do agente incluía uma menção a `ui-user`, dos cards de ativação do painel. O card do passo 1.5 saiu quando a escuta armou. Nos dois despertares, o estado intermediário foi `notified` com `busy: true`, e a escuta voltou a `listening_delegated`.

## Retomada fria e consumo

Antes do passo 2.7, o rollout tinha 976.789 bytes, 7 turnos concluídos e 3.083.392 tokens acumulados. A menção chegou já com a geração 2 desligada. O card mostrou `running` na primeira tentativa e terminou em `done`, com uma resposta. A recusa `codex_required_mcp_failed` não apareceu. O caminho condicional de razão de falha não foi acionado.

O registro do card gravou 404.179 tokens de entrada, dos quais 393.856 em cache, e 280 de saída. Esses valores coincidem exatamente com a diferença dos contadores nativos entre o início e o fim. O total acumulado depois foi 3.487.851. O card concluído saiu do painel conforme previsto. A contagem por turno foi verificada no registro durável do card e no rollout.

## Ctrl+C e limpeza

Árvore observada imediatamente antes do Ctrl+C:

- `bash.exe` PID 22460, pai 22504.
- `bash.exe` PID 28432, pai 22460.
- `bash.exe` PID 21020, pai 28432.
- `node.exe` PID 6668, pai 21020.
- `codex.exe` PID 22096, pai 6668.

Árvore depois de **um** Ctrl+C:

- `bash.exe` PID 22460, pai 22504.
- `bash.exe` PID 28432, pai 22460.

A linha voltou ao prompt do Git Bash. Os PIDs do wrapper e do Codex nativo deixaram a árvore. O host compartilhado continuou registrado como host da bancada, separado da árvore do terminal. Ao encerrar a bancada, uma tentativa de limpeza encontrou `Access denied` no Windows. Na leitura seguinte, os 10 PIDs rastreados já estavam inativos e nenhuma árvore deles permanecia. Removi o socket verificado e as duas raízes descartáveis. Os arquivos do build conferidos mantiveram os mesmos hashes.

## Desvios de condução

- A cópia descartável do Codex exibiu a revisão de hooks na primeira abertura. Usei a opção de pular indicada na tela, sem confiar hooks da bancada.
- O usuário sinalizou interferência com terminal durante a finalização. Parei novas aberturas e segui apenas com conferência dos processos já encerrados, consolidação e remoção dos temporários. A origem de uma eventual janela visível não foi determinada pelas capturas.
- A reinstalação da mesma versão npm do context-mode ocorreu antes da J13, numa exceção de manutenção. O MCP voltou a responder e o diagnóstico confirmou o esquema saudável. O hash do `config.toml` permaneceu igual nessa operação.

A entrega preserva 64 capturas. O custo de escuta no-daemon é o limite conhecido do pedido e fica separado da lista de defeitos.
