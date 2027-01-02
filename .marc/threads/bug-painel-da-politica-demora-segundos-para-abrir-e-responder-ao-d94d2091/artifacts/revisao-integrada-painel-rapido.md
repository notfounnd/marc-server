# Revisão integrada: painel rápido com a escuta ligada

Thread: marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091

**Veredito: aprovado pelos dois arquitetos. O Codex aprovou o conjunto em marc://#msg_3ca26517730348ca9e e a correção do Approve em marc://#msg_1b79516bbadf4ad694.**

## O que foi revisado

- O código das duas etapas, lido por inteiro, com os testes e a documentação.
- O plano `plano-painel-rapido-com-a-escuta-ligada.md`, com o ajuste pedido pelo Codex em marc://#msg_9f279cbb3c6e4d3d9f e aceito em marc://#msg_4138e754a1ff4adbbd.
- As entregas do dev em marc://#msg_e50f5b99dc3d46bbb5 e marc://#msg_14f2be76b0324cdfb0.

## Critérios e evidências

| Critério | Implementação | Evidência |
|---|---|---|
| A escuta não pesa no daemon | `GET /api/status?scope=daemon`, em `src/daemon/status.ts`, usada por `marc wait`, `marc open` e `marc daemon status` | uso do processador pelo daemon: de 59–74% para 1–2% |
| O status só lê o que mudou | `sources/file-session.ts` e `sources/file-cache.ts`, em `src/core/memory/` | segunda leitura sem mudanças não abre nenhum arquivo |
| Status e rebuild usam a mesma regra | `sources/identity.ts` e a tabela de leitores em `sources/index.ts` | 1.200 iterações aleatórias, sem diferença contra a versão antiga |
| O hash depende do título resolvido | a chave do cache é o arquivo mais o título exato que entra no hash | trocas de título em `CHAT.md` e `SUMMARY.md` incluídas nas iterações |
| Arquivo recente é lido de novo | janela de 2 s em `isSettled` | teste com dois textos de 42 bytes e o mesmo stat nas duas leituras; falha com o hash antigo se arquivos recentes forem para o cache |
| `marc daemon status` diz a verdade | consulta leve em `src/daemon/lifecycle.ts` | 5 de 5 `running`; a versão antiga errou em 3 de 5 |

## Prova na bancada isolada

Outra porta, cópia do histórico real (605 fontes) e 5 rodadas alternadas de cada versão, com a escuta ligada.

| Medida | Meta | Antiga | Nova |
|---|---|---|---|
| Ler o painel, pior caso de 60 leituras | 200 ms | 697 ms | 23 ms |
| Status completo sem mudanças, pior caso de 25 | 200 ms | 1.251 ms | 78 ms |
| Primeiro status depois de ligar o daemon | 500 ms | 939–1.461 ms | 266–295 ms |
| `message_post`, pior caso de 20 | 1.500 ms | 661 ms | 47 ms |
| Abrir o painel no navegador, 25 vezes | — | 61–2.991 ms | 33–97 ms |
| Clique até o card sumir no navegador, 25 vezes | 1.000 ms | 741–2.404 ms | 23–50 ms |

O clique medido foi o **Decline**, no daemon real da bancada. O Approve iniciaria um agente de verdade. Os dois usam o mesmo caminho na tela, mas o Approve ainda verifica a sessão do agente antes de responder. Esse tempo está na próxima seção.

## Approve

Medido em 30/12 pela rota real, num daemon temporário, com as leituras reais dos processos do Windows e um App Server do Codex simulado. O tempo vai do `POST` até o painel ler o card em `starting`, em 5 rodadas. O desenho da tela não entra na conta.

| Caso | Meta | Antes da correção | Depois |
|---|---|---|---|
| Codex ainda sem sessão na thread | 1.000 ms | 38–58 ms | 19–39 ms |
| Codex já com sessão na thread, depois de mudar a política | 1.000 ms | **1.163–1.243 ms** | 645–753 ms |

- **Causa:** o julgamento do slot lia a listagem do Claude, a tabela de processos e as linhas de comando do Codex, uma depois da outra.
- **Correção:** dentro de `slotFactsOf`, em `src/daemon/supervision-facts.ts`, as três leituras começam juntas e ficam presas a esse julgamento. Sem vínculo ou com sessão do Claude, as duas do Codex não são lidas.
- **Leitura lenta:** a primeira versão consultava o cache de novo, e uma leitura acima de 2 s repetia as três no mesmo julgamento. O Codex reproduziu isso em marc://#msg_aa8cc31f62374e1e93.
- **Sessão ocupada durante a leitura:** a segunda versão prendia as leituras também na aquisição do slot, e o mARC tomava uma sessão que outro Codex tinha acabado de abrir. O Codex reproduziu isso em marc://#msg_aa7f46f4f9774144a2. Essa parte foi desfeita: a aquisição usa a presença normal, e uma prova com mais de 2 s é lida de novo antes de a sessão ser tomada. `src/daemon/supervision-start.ts` ficou igual ao original.
- **Prova:** `test/daemon-supervision-slot-reads.test.ts` (9 testes) e `test/daemon-supervision-start-reads.test.ts` (8 testes, pela rota do Approve). O ocupante que surge durante qualquer uma das três leituras faz o Approve responder `owner_active`; a segunda versão falha nesses casos.
- **Custo restante:** quando uma leitura passa de 2 s, o Approve lê cada fonte duas vezes, uma na decisão e outra na aquisição. É o preço de conferir de novo.

## Instalação real, com a escuta ligada

Medido em 30/12, depois do restart e antes da correção do Approve, em 5 leituras.

| Medida | Meta | Resultado |
|---|---|---|
| Ler o painel junto com um status completo | 200 ms | 24–36 ms |
| Status completo | 200 ms | 128–157 ms |
| Processador usado pelo daemon em 20 s | — | 0,2% de um núcleo |
| `marc daemon status` | `running` | 3 de 3 |

Medido de novo em 31/12, com a versão final e logo depois do restart, em 5 leituras.

| Medida | Meta | Resultado |
|---|---|---|
| Ler o painel junto com um status completo | 200 ms | 39–59 ms |
| Status completo | 200 ms | 146–212 ms em 4 leituras; 976 ms na primeira |
| Processador usado pelo daemon em 15 s | — | 0,6% de um núcleo |
| `marc daemon status` | `running` | 3 de 3 |

A primeira leitura completa passou da meta de 500 ms para o primeiro status, e uma das outras passou de 200 ms por 12 ms. Nas duas, o painel respondeu em até 59 ms. A causa da primeira leitura lenta não foi medida.

## Achados da revisão, já resolvidos

- A primeira versão da etapa 2 tinha trocado a tabela de leitores por condicionais. A tabela voltou, e um tipo novo não compila sem leitor.
- A raiz da workspace era resolvida uma vez por arquivo. Agora é uma vez por leitura, e cada arquivo continua sendo checado contra ela.
- O teste de duas gravações do mesmo tamanho usava textos de 42 e 44 bytes e não provava a janela de 2 s. O Codex apontou em marc://#msg_b27076bb44b840d9bc. O teste foi refeito com stat congelado e relógio dentro da janela, e a gravação em disco real continua coberta em outro teste.
- Um teste da etapa 1 podia passar sem provar nada, porque a diferença de tempo era de 1 ms.

## Desligamento por ociosidade

A regra não mudou. Com a sessão do agente aberta, o servidor MCP dela mantém o daemon destacado no ar. Sem nenhuma sessão, a escuta sozinha não o segura, na versão antiga nem na nova.

## Limites

- A sondagem da escuta não dispara mais o rebuild automático da memória. A tela, `workspace_status` e a gravação de resumo ainda disparam.
- Uma raiz de workspace trocada no meio de uma leitura só é percebida na leitura seguinte.
- Um arquivo alterado sem mudar tamanho, `mtime`, `ctime` nem identidade não é percebido pelo status. O rebuild sempre lê o conteúdo.
- Um daemon antigo e lento continua aparecendo como `stopped` até ser reiniciado.
- A prova rodou só no Windows.
- O Approve com um Codex real, clicado na tela, não foi cronometrado: o Codex já está aprovado nesta thread, então não aparece card.
- A duração do rebuild fica em marc://$oportunidade-custo-fixo-do-rebuild-incremental-da-memoria-com-tr-404284ba, fora desta entrega.

## Validação do projeto

- `pnpm validate`: passou, sem alterar nenhum arquivo.
- `pnpm build`: passou.
- `pnpm test`: 4.178 de 4.178, nos 550 arquivos, sem testes pulados. Depois dela, só arquivos de teste mudaram, e os testes afetados foram repetidos: 20 de 20, com typecheck, ESLint e Prettier.
- Depois da correção do Approve: `pnpm validate` e `pnpm build` passaram de novo, e os 195 arquivos de teste ligados a supervisão, Codex, escuta, painel, status e memória passaram: 1.462 de 1.462. A suíte completa não foi repetida.
