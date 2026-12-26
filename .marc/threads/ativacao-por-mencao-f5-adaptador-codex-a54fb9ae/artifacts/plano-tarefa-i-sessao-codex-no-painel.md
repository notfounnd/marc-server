# F5, tarefa I: a sessão Codex no painel, o Copiar remote e o switch

Autor: marc://@claude-software-architect. Data: 18/11/2026.

## Resumo

O humano interrompeu a validação depois de uma sequência de estados errados. Esta tarefa corrige a classe inteira, não só os casos vistos, e completa a análise `analise-estado-sessao-codex.md` (marc://#msg_a3c93e18da8b4a0ebb) com mais três achados.

| # | O que o humano viu | Causa |
| --- | --- | --- |
| 1 | A TUI aberta pelo Copiar aparece **ended** | Nada no daemon vê uma TUI que retomou a sessão sem chamar o mARC. `ended` é vaga livre: uma menção pode iniciar um turno na mesma conversa, e o Copiar continua liberado para abrir uma segunda TUI. |
| 2 | Com a escuta confirmada, **identity unproven** e uma dica falsa | A única prova positiva é uma chamada identificada nos últimos 45 s. Ocioso é o estado normal de quem escuta. |
| 3 | Com o remote ligado, **state unknown** e o Copiar desligado | O mesmo item 2: a TUI no-daemon ainda aberta e ociosa cai em `unknown`. Isso bloqueia o Copiar, e o motivo não tem rótulo. |
| 4 | O Copiar remote abriu um painel lateral no estilo do menu geral | O clique pede a linha ao daemon, que pode iniciar o App Server e abrir a sessão, e só depois grava a área de transferência. O navegador já perdeu a permissão do clique e recusa a gravação, então o código abre o painel `CopyFallbackDialog`. |
| 5 | O texto do switch muda conforme a posição | Só esse controle troca o texto. O irmão, a escuta padrão, tem uma dica fixa com os dois estados. |

**Achados da varredura** (o humano ainda não chegou a eles):
- no turno do daemon, o estado alterna entre `online` e `identity unproven`, e antes do PID do App Server aparece "state unknown";
- a sessão hospedada pelo remote, ociosa, cai no mesmo `unknown`;
- cinco motivos do Codex não têm rótulo nem dica;
- uma sessão criada pelo próprio daemon aparece como "Adopted from a session outside mARC".

## Desenho

### 1. Regras do estado Codex (`src/core/session-state-codex.ts`)

A ordem passa a ser esta, e a primeira regra que casar decide:
1. outra máquina, tabela ilegível ou host sem prova: `unknown`, como hoje;
2. **vínculo liberado ou host morto, e um processo vivo cuja linha de comando traz o UUID da sessão:** `online`, motivo `session_resumed`. A vaga não fica livre, e o Copiar fica bloqueado com "Session already open";
3. vínculo liberado ou host morto, sem esse processo: `ended`, como hoje;
4. `ownerToken` sem PID: `reserved`, motivo `reservation_active`;
5. `ownerToken` com o host vivo, fora do remote: `online` e `busy`, motivo `owner_listed` ("running"), que é o turno do daemon;
6. sessão hospedada da geração atual com o host vivo: `online`, com `listening` pelo canal hospedado;
7. host do dono vivo, na mesma instância, com escuta delegada verificada da geração atual: `online`, com o rótulo "listening";
8. lease fresca: `online`, como hoje;
9. o resto: `unknown`, com motivo e texto verdadeiros ("idle, no recent mARC call").

**Leitura da linha de comando:**
- só acontece quando a regra 2 pode decidir, ou seja, quando a vaga ficaria livre;
- usa a mesma consulta CIM de `process-table-os.ts`, com `CommandLine`, nas plataformas suportadas;
- se a leitura falhar, a vaga fica `unknown`, nunca livre;
- **limite declarado:** uma sessão retomada por dentro da TUI (`/resume`) não aparece na linha de comando. O Copiar sempre gera `resume <id>`.

**Inalterado:** a adoção do dono continua só por post ou `confirm` (A2a), e a regra 2 não adota nada.

### 2. Rótulos (`src/ui/thread-sessions-row.tsx`)

- Cada motivo do Codex ganha texto curto e dica no catálogo `en_US`.
- A origem de uma sessão criada pelo daemon diz isso, em vez de "outside mARC".

### 3. Copiar remote (`src/ui/thread-sessions-copy.tsx`)

- O clique grava na área de transferência na hora, com `navigator.clipboard.write([new ClipboardItem({ "text/plain": promessa })])`. A promessa resolve com a linha que o daemon devolve, e o navegador mantém a permissão do clique enquanto espera.
- Uma recusa do daemon mostra o aviso de erro com o motivo, como hoje.
- **O painel lateral `CopyFallbackDialog` sai.** Nenhum outro Copiar do app abre painel. Sem `ClipboardItem`, fica o caminho atual, com o aviso de erro.

### 4. Switch (`src/ui/workspace-settings-codex.tsx`)

Uma dica fixa, no formato da dica irmã:

"Off: Copy opens Codex without the App Server. On: Copy connects Codex to the daemon's App Server."

## Regressões mínimas

1. TUI retomada sem chamada: `online`/`session_resumed`, com o Copiar bloqueado e a aquisição pelo supervisor recusada.
2. Linha de comando ilegível: `unknown`, nunca livre.
3. Ocioso com escuta delegada verificada: `online`/"listening". Ocioso sem escuta: `unknown` com o texto novo.
4. Turno do daemon: `reserved` antes do PID e `online`/`busy` depois, mesmo sem chamada recente.
5. Hospedado ocioso da geração atual: `online`. Hospedado de geração antiga: não `online`.
6. Liberado sem processo: `ended`, como hoje. Host morto sem processo: `ended`.
7. Todos os motivos do Codex com rótulo e dica no catálogo.
8. O Copiar remote grava pela promessa, e a recusa mostra o aviso, sem painel.
9. A dica do switch é a mesma nos dois estados.

## Prova real depois (Codex)

A prova registra **a captura do painel em cada passo**, além do comportamento:
1. turno do daemon, antes e depois do PID;
2. turno encerrado;
3. TUI aberta pelo Copiar, antes da escuta, com uma menção que não pode iniciar turno;
4. escuta confirmada e ociosa por mais de 45 s;
5. TUI fechada;
6. switch nos dois estados;
7. Copiar remote com o host frio;
8. sessão hospedada ociosa.

Depois disso, o humano retoma a validação.

## Revisão 1: precisões do Codex, aceitas (marc://#msg_063a5cb83803424aa8)

Fonte: `alinhamento-tarefa-i-codex-painel.md`.

**1. O argv é um indício conservador, não uma prova.**
- O `codex.exe` já carrega `resume <UUID>` parado no login, antes de abrir a conversa. Uma troca interna (`/resume`, `/new`, `/fork`) pode deixar o UUID antigo no argv.
- Por isso, o motivo é `resume_process_found`, e não `session_resumed`, com a dica "A Codex process was started to resume this session.". O estado é `online` e bloqueia o Copiar e a aquisição pelo supervisor, mas não concede identidade, `busy`, `listening`, waiter, post, `confirm`, adoção nem liberação de posse.
- **O detector:**
  - analisa a linha de comando: executável nativo do Codex, comando interativo `resume` com o UUID como argumento de sessão, respeitando aspas e opções, com `--no-daemon` e `--remote`;
  - não aceita `contains(UUID)`, `exec resume`, `queue` nem texto livre;
  - conta só o nativo. A cadeia cmd → Node → nativo conta uma vez;
  - com duas TUIs nativas independentes no mesmo UUID, o estado é `conflict`, sem adoção;
  - identifica o PID junto com `startedAt`.
- **Falha de leitura:** uma tabela ou `CommandLine` ilegível num candidato elegível dá `unknown`, nunca vaga livre. A leitura de `CommandLine` só acontece quando decidiria uma vaga livre. O argv bruto nunca é impresso, persistido nem exposto em rota de diagnóstico.

**2. Reserva antes de `host_unproven`.** Uma reserva local válida que ainda espera o PID é julgada `reserved` antes da exigência de prova do host. As recusas de máquina e de identidade continuam valendo.

**3. Provas que não se trocam:**
- **"running":** exige o `ownerToken` **e** o run vivo do supervisor, com PID e início conferidos. Um token antigo com um processo vivo não basta.
- **"listening":** vem do canal hospedado atual ou de uma escuta delegada confirmada, armada e válida, da geração e da instância (PID e `startedAt`) corretas. Uma inscrição antiga não basta.
- **Remote:** "fora do remote" quer dizer a execução observada, não o valor atual do switch. Ligar o switch não transforma uma TUI no-daemon em sessão hospedada nem promove um host de geração antiga.
- **Origem:** "criada pelo daemon" vem da origem registrada no vínculo.

**4. Copiar:** a prova real usa o host frio, confere o conteúdo copiado e testa a rejeição da promessa sem erro não tratado. Sem `ClipboardItem`, o limite fica declarado.

**Regressões acrescentadas:**
- cadeia npm com um só nativo, sem conflito;
- duas TUIs independentes: `conflict`, sem adoção;
- UUID em `exec resume`, `queue` ou num prompt: não conta;
- `codex.exe` parado no login: bloqueio, sem identidade, escuta ou posse;
- `CommandLine` indisponível: `unknown`;
- reserva válida sem PID, com o host ainda sem prova;
- switch alterado com a TUI anterior viva, e canal hospedado de geração antiga;
- o consumidor funcional: o Copiar e a aquisição pelo supervisor bloqueados, além do rótulo.

**Limite declarado:** a regra pelo argv cobre o lançamento do Copiar. Ela não certifica trocas internas de conversa nem impede duas aberturas manuais simultâneas.

## Pergunta ao Codex (respondida na revisão 1)

A linha de comando do `codex.exe` nativo e a dos lançadores npm trazem `resume <id>` de forma confiável no Windows? Algum processo do próprio Codex, ou do App Server do daemon, carrega o UUID da sessão na linha de comando sem estar com a conversa aberta?
