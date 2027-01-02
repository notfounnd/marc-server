# Plano: painel rápido, mesmo com a escuta ligada

Thread: marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091

Plano aprovado pelo humano em 29/12/2026. Falta o parecer do Codex.

## Contexto

O painel da política leva de 4 a 8 segundos para responder enquanto a escuta do Claude está ligada, e é nesse momento que o humano clica em Approve. Sozinho, ele responde em cerca de 10 ms.

**Causa confirmada em 29/12, só com leituras:** a rota `/api/status` do daemon leva de 2,1 a 2,5 s. Uma leitura do painel feita durante ela esperou 2,0 s. Dois fluxos usam essa rota:

| Quem chama | Quando | Efeito |
|---|---|---|
| `marc wait` | a cada 2 s | o daemon nunca descansa |
| A própria tela | a cada mudança na workspace, inclusive depois de um clique | cada clique paga cerca de 2 s, **mesmo sem a escuta** |

**Por que a rota é lenta:** para dizer se a memória está atualizada, ela relê as 604 fontes (60 MB) e refaz todo o preparo do rebuild: divide os textos em trechos e reanalisa o `CHAT.md` inteiro para cada anexo. Depois descarta tudo e usa só o hash. O custo cresce com o histórico do projeto.

| Medição fora do daemon | Tempo |
|---|---|
| Status da memória hoje | 0,9 s |
| Ler as 604 fontes e calcular o hash | 0,12 a 0,14 s |
| Só conferir se os arquivos mudaram, com a checagem de links atual | 0,05 a 0,07 s |

**Defeito novo, da mesma causa:** `marc daemon status` diz `stopped` com o daemon rodando, porque desiste depois de 1 s.

**Resultado esperado:** o painel responde na hora, com ou sem a escuta, em projetos com muito histórico.

## Desenho

### 1. A escuta usa uma consulta leve

- `GET /api/status?scope=daemon` devolve só o módulo `daemon`, sem ler nenhuma workspace.
- Passam a usá-la quem só quer saber se o daemon está no ar e aceita o token:
  - a sondagem de `marc wait` e `marc open` (`src/cli-open-session.ts`, `src/cli-open-discovery.ts`);
  - `marc daemon status` (`src/daemon/lifecycle.ts`);
  - a tela simples de reserva (`src/daemon/ui-client.ts`).
- **Por que um parâmetro e não uma rota nova:** um daemon antigo ignora o parâmetro e responde o status completo. Assim, atualizar o pacote com o daemon antigo no ar não quebra a escuta. A rota também continua fora da contagem de atividade, então o daemon destacado ainda se desliga quando fica ocioso.
- `/api/status` sem parâmetro mantém o formato atual. Um `scope` desconhecido recebe 400.
- Não mudam: o intervalo de 2 s, as regras de falha da escuta e os códigos de saída.

### 2. O status da memória só confere o que mudou

- **Impressão digital da fonte:** o status passa a obter de cada fonte só o caminho, o tipo, a thread, a autoridade e o hash, sem criar trechos. `compareSourcesToManifest` e `buildMemoryStatus` já usam apenas esses campos, então aceitam um tipo menor.
- **Regra única do hash:** os leitores em `src/core/memory/sources/` montam a impressão digital, e o rebuild a completa com os trechos. Status e rebuild não podem ter cópias da regra, porque "desatualizado" significa que o rebuild tem trabalho a fazer.
- **`CHAT.md` analisado uma vez por thread,** e não uma vez por anexo.
- **Cache em memória, por processo e workspace,** com dois níveis e uma regra só para todos os tipos de fonte:
  - **Fatos de um arquivo:** o que sai só do conteúdo dele, como título, ID da thread e mensagem que cita cada anexo. A chave é o caminho, o tamanho, o `mtime` e o `ctime`.
  - **Hash da fonte:** a chave é a do arquivo **mais o texto exato que `sourceHash` recebe como título**. Esse texto é recalculado em toda leitura, a partir dos fatos atuais.
- **Dependência entre arquivos, apontada pelo Codex:** o título resolvido vem do `CHAT.md` e, sem ele, do `SUMMARY.md`. Mudar um arquivo pode alterar o hash do resumo, do chat e de todos os anexos da thread. A chave acima cobre os três casos sem exceção por tipo.
- **Arquivo recém-alterado não entra no cache:** se o `mtime` ou o `ctime` tiver menos de 2 s, o conteúdo é lido de novo na próxima vez. Isso cobre duas gravações do mesmo tamanho no mesmo instante do relógio do disco.
- **Fonte removida** sai do cache.
- **Seleção preservada:** threads fechadas, limites e deduplicação de documentos e autoridade vêm do mesmo código que o rebuild usa.
- **O rebuild nunca usa o cache:** sempre lê o conteúdo real.
- **A checagem de links continua em cada arquivo** (`isPhysicallyContained`), para o conjunto de fontes ser o mesmo do rebuild.

A tela não muda. Ela chama a mesma rota, que passa a responder rápido.

**Ganho colateral, não prometido:** o clique em rebuild lê esse status duas vezes antes de responder, então também deve reagir mais rápido.

## Arquivos

- **Daemon:** `src/daemon/server.ts`, `status.ts`, `lifecycle.ts`, `ui-client.ts`.
- **CLI:** `src/cli-open-session.ts`, e o comentário em `src/cli-open-discovery.ts`.
- **Memória:** `sources/` (`contract.ts`, `index.ts`, `artifact.ts`, `chat.ts`, `summary.ts`, `rules.ts`, `document.ts`), um arquivo novo para o cache, `source-comparison.ts`, `status.ts` e `operations.ts`, todos em `src/core/memory/`.
- **Documentação:** `docs/ui-and-daemon.md` (rota e diagnóstico) e `docs/memory.md` (como o status decide que está desatualizado).

## Execução

1. **Codex:** avalia este plano na thread. O dev só começa com o **concordo** dele escrito na thread. Nesse momento, a etapa passa para Execution.
2. **Um dev, em duas etapas:** primeiro a consulta leve, depois o status da memória. Cada defeito começa por um teste que o reproduz.
3. **O arquiteto Claude revisa o conjunto e roda a prova.** A etapa passa para Review, e o Codex revisa na thread.
4. **Entrega:** o encerramento só acontece com a autorização do humano, que também faz o commit.

## Verificação

**Testes automáticos:**
- `scope=daemon` responde sem ler workspace, exige o token e não conta como atividade; o status sem parâmetro mantém o formato;
- a escuta e `marc open` pedem a consulta leve, e um daemon que ignora o parâmetro continua aceito;
- `marc daemon status` diz `running` mesmo quando o status completo demora;
- **equivalência:** para as mesmas fontes, status e rebuild chegam aos mesmos caminhos e hashes, em todos os tipos de fonte;
- **equivalência com o cache aquecido,** depois de cada mudança abaixo, comparando todas as fontes da thread com as do rebuild:
  - só o título do `CHAT.md` muda: mudam os hashes do resumo, do chat e dos anexos;
  - o `CHAT.md` não tem título e só o do `SUMMARY.md` muda: mudam os mesmos hashes;
  - um anexo passa a ser citado por outra mensagem;
  - conteúdo alterado com o mesmo tamanho, arquivo criado e arquivo removido;
  - autoridade de um documento alterada nas configurações;
- uma segunda leitura sem mudanças não abre os anexos de novo; o rebuild sempre abre.

**Prova na bancada isolada,** com outra porta e uma cópia do histórico real, versão antiga contra nova, 5 rodadas:

| Medida | Meta |
|---|---|
| Painel com a escuta ligada | até 0,2 s |
| Status completo, sem mudanças | até 0,2 s |
| Primeiro status depois de ligar o daemon | até 0,5 s |
| Clique em Approve no navegador até o estado novo | até 1 s |
| Carimbo do `message_post` com a escuta ligada | sem estourar 1,5 s |

Se uma meta falhar, a etapa que pesa é medida antes da entrega. A meta não é afrouxada. A bancada é apagada no fim.

**Projeto:** `pnpm validate`, `pnpm build` e `pnpm test`, uma vez, no fim. **Depois:** o humano reinicia o daemon e as sessões, e o arquiteto Claude mede na instalação real, com a escuta ligada.

## Fora do escopo

- `404284ba`: a duração do rebuild em si, que tem outras etapas a medir.
- `484c9c8d`, `294d458c` e `a4465aae`.
- Os 60 MB de anexos no histórico, quase todos capturas de teste da F5. Eles não são apagados aqui.
