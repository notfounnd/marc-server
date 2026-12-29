# Revisão integrada: motivo dos erros, trava no painel e Approve

Revisão do arquiteto Claude em 29/12/2026, sobre o código final na árvore de trabalho.

**Veredito: aprovado pelo arquiteto Claude e pelo Codex**, que respondeu em marc://#msg_bbd7008193f24d20b8.

**Conferência na instalação real do humano, em 29/12/2026:** o daemon e o MCP rodam o build final. As leituras do painel levaram de 13 a 57 ms, com a escuta desligada. Uma mensagem com 31 linhas e uma escrita com o sufixo foram recusadas com o motivo, sem gravar nada. O clique no Approve não foi testado ali, porque não havia card pendente.

## Escopo e fontes

- **Threads:** marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8 e marc://$investigacao-message-post-retorna-internal-error-generico-com-su-d240bea4.
- **Contrato:** `plano-motivo-dos-erros-trava-e-approve.md`, aceito em marc://#msg_e8b1ebe1e20147caa3.
- **Lido:** todo o diff de `src`, os testes novos e alterados, os documentos e o ADR 0009.

## Critérios e evidência

| Critério | Onde está | Evidência |
|---|---|---|
| A ferramenta diz por que recusou | `src/core/operation-error.ts`, `src/mcp/tool-registration.ts`, `src/core/guards.ts` | testes por código e pelo MCP real; Codex real, 5 de 5 |
| Erro inesperado não vaza detalhe | `refusalOf` em `src/mcp/tool-registration.ts` | testes do envelope, sem caminho, corpo, token ou exceção |
| Recusa de entrada não avança etapa nem gasta reserva | `assertMessageWritable`, chamado antes do carimbo | testes de recusa com `advanceTo` |
| "Não gravada" separado de "incerta" | `appendWithStamp` em `src/core/threads.ts`, `src/mcp/message-write-failure.ts` | testes de falha antes e depois do início da escrita |
| Anexo não sai da pasta da thread | `src/core/artifacts.ts` | testes com sufixo, `../` e nomes reservados do Windows |
| Ler a thread não espera a trava do índice | `src/core/thread-resolution.ts`, `src/core/thread-index.ts`, `src/daemon/route-targets.ts` | bancada com a trava ocupada, 5 de 5 |
| O Approve não volta depois do clique | `src/ui/thread-activation-sync.ts`, `src/ui/use-thread-activation.ts` | navegador, 7 casos em 5 rodadas |
| O motivo de uma ação recusada continua legível | `actionFailure` no estado, mostrado no rodapé | navegador, caso 7, com o painel fechado e reaberto |

## Defeitos reproduzidos na versão anterior

A versão do último commit rodou na mesma bancada, uma vez:
- **Trava ocupada:** painel, `thread_info` e `thread_list` falharam depois de 10 s. A tela mostrou "Timed out acquiring write lock for thread-index.", o mesmo texto que o humano viu em 26/12.
- **Approve:** o botão voltou a ficar ativo depois do clique, antes de o estado novo chegar.

## Prova na bancada isolada

Daemon próprio, outra porta e workspace temporária.

| Prova | Resultado na versão nova |
|---|---|
| Painel com a trava ocupada | 5 de 5; abre em 0,2 a 0,3 s, sem gravar o índice |
| Recusar e aprovar com leitura atrasada | 5 de 5 cada |
| Leitura que falha depois do clique | 5 de 5; o card se atualiza sozinho, e o Save continua disponível |
| Fechar e reabrir o painel | 5 de 5 |
| Trocar de thread no meio e voltar | 5 de 5 |
| Card velho ao voltar para a thread | 5 de 5 |
| Recusa do daemon | 5 de 5 |
| Codex real com 3.110 caracteres | 5 de 5; recebeu o motivo, encurtou e gravou uma mensagem só |

## Checagens do projeto

- `pnpm validate`: passou, sem alterar arquivos.
- `pnpm build`: passou.
- `pnpm test`: 4.149 de 4.149.

## Achados corrigidos durante a revisão

- A falha ao soltar a trava depois da escrita era informada como "não gravada". Agora é "incerta".
- O card antigo aparecia com botões ativos ao voltar para a thread.
- Uma gravação de outra ação liberava o card cedo demais.
- O Save ficava preso enquanto a atualização da tela falhava, e o humano não conseguiria desligar a política.
- Numa recusa, o card mostrava o JSON do daemon, e a primeira correção fazia o motivo sumir com o card.

## Limites

- **Aprovar com sucesso, no navegador:** a resposta do daemon foi simulada, para não iniciar um turno real. A recusa usou o daemon de verdade.
- **O hook da tela** não tem teste automático próprio. A prova dele é a bancada no navegador.
- **Prova do Codex real:** rodou antes do último ajuste da tela. O código do MCP e do core não mudou depois.
- **Trava do índice em 26/12:** não se sabe quem a segurou. O painel deixou de depender dela, mas uma trava abandonada ainda pode atrasar gravações.
- **Lentidão do painel:** não é resolvida aqui. A causa medida está em marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091.
- **Turno que termina sem responder:** continua em marc://$bug-turno-termina-como-concluido-sem-conferir-que-a-resposta-ent-484c9c8d.
