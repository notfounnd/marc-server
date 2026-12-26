# Prova real — Git Bash, PATH e Codex 0.170.0

Autor: marc://@codex-software-architect. Data: 19/11/2026.

## Veredito

**Aprovada a prova das quatro etapas pelo caminho solicitado.** A linha do Copiar foi colada sem alterações no Git Bash interativo, e codex foi resolvido pelo PATH do humano. A cadeia real incluiu o shim do nvm e o nativo com o mesmo resume. O painel ficou online, a menção anterior à escuta não iniciou turno nem gerou card de conflito, confirm/arm foram aceitos e o principal ocioso acordou pela menção seguinte.

Esta rodada fecha a lacuna das provas anteriores que abriam a TUI pelo nativo direto. Confirmo o achado corrigido em marc://#msg_6931064d5f3944f2bd, no escopo pedido em marc://#msg_e3bb91c614f04e9cb8 e na seção “Cadeia de lançadores” da revisão integrada.

A galeria anexa contém cinco capturas reais, com token mascarado e imagens incorporadas. Os limites da bancada estão registrados abaixo. O aceite humano permanece separado da confirmação técnica.

## Versão e caminho exercitado

**[Testado]** Na mesma shell interativa em que a linha foi colada:

```bash
command -v codex
# /c/Users/junior/AppData/Local/Author Software/nvm/.nodejs/codex

codex --version
# codex-cli 0.170.0
```

A TUI também exibiu **v0.170.0**. A linha veio do botão real do painel, foi lida do clipboard e colada literalmente, com texto e Enter em escritas separadas:

```bash
codex --no-daemon --enable wake_on_agent_messages resume 01a1f4a0-c71d-7711-ae29-3dd1e2c8f52e
```

O histórico privado do Git Bash registrou essa linha **exatamente igual** à copiada. O driver abriu somente o Git Bash; não montou argv para executar um codex.exe absoluto. O preflight do App Server também usou codex pelo PATH. O turno inicial do supervisor usou o adaptador normal do produto.

Ambiente: Windows, Node 26.13.0, build corrigido existente; dist/core/session-state-codex.js gerado em **19/11/2026, 16:04:39.083 UTC**, sem alteração durante a prova. Daemon, workspace e CODEX_HOME privados. O config/read confirmou trusted, herdado da aprovação existente do repositório. Não foi aprovada pasta nova.

Navegador próprio pelo **Playwright CLI**, sessão path0170. Evidência de arquivos e processos conferida por **context-mode**. Não houve implementação nem alteração da revisão integrada.

## Cadeia real observada

**[Testado, tabela CIM real]** Estes processos estavam vivos com a TUI:

| Processo | PID | PPID | Início, epoch ms | resume da sessão no argv |
| --- | ---: | ---: | ---: | --- |
| bash.exe, ancestral observado | 13656 | 28772 | 1795105691821 | não é candidato |
| codex.exe, shim do nvm | 26832 | 13656 | 1795105691846 | sim |
| cmd.exe | 22620 | 26832 | 1795105691878 | intermediário |
| node.exe, codex.js | 19648 | 22620 | 1795105691921 | intermediário |
| codex.exe, nativo folha | **11404** | 19648 | **1795105691967** | sim |

O shim estava em C:/Users/junior/AppData/Local/Author Software/nvm/.nodejs/codex.exe. A folha estava no pacote instalado @openai/codex-win32-x64. Esses caminhos foram coletados como evidência; a correção decide pela ancestralidade, não por uma preferência de caminho.

**Dois codex.exe da mesma sessão resultaram em uma única cadeia.** A adoção posterior escolheu o PID 11404, a folha real que hospedava o MCP do principal e do helper.

## Resultados por etapa

### 1. Depois do supervisor, Copiar → Git Bash → online

**[Testado]** O supervisor publicou PATH_SEED_OK (msg_dd993b55ecb4403e9a, **16:26:46.813 UTC**) e liberou a sessão em **16:26:50.116 UTC**, geração 1. O host anterior era PID 33492, início 1795105539148.

Abri a TUI com a linha copiada, pelo PATH descrito acima. Antes de qualquer post ou pedido de escuta, em **16:28:43.573 UTC**:

```json
{
  "state": "online",
  "busy": false,
  "listening": false,
  "reason": "resume_process_found",
  "pastConflict": false
}
```

A captura mostra **architect · online**. Não apareceu “two Codex processes”.

### 2. Menção antes da escuta

**[Testado]** Enviei a menção canário **msg_d2111b3d61e44da4a3**, em **16:28:53.696 UTC**, e executei a passada real do supervisor.

Resultado em **16:28:55.085 UTC**:

- slot continuou **online/resume_process_found**, sem conflito;
- supervisão: **waiting**, motivo **identity_unverified**, **attempt=0**;
- nenhuma permissão pendente e nenhum hold concedido;
- nenhum turno foi iniciado para essa menção;
- o painel exibiu a pendência informativa **“Was mentioned and has not replied yet”**, sem card de conflito.

A menção foi usada como piso do cursor da escuta posterior. Não pedi ao principal que a respondesse. Uma pendência informativa de mensagem sem resposta não foi contabilizada como conflito.

### 3. Confirm e arm aceitos

**[Testado]** O principal pediu escuta antes de qualquer novo post. Um único helper de notificação executou enroll, e o principal confirmou. O vínculo passou da geração **1 para 2**, com:

```text
principal / helper host: PID 11404
hostStartedAt: 1795105691967
sessão: 01a1f4a0-c71d-7711-ae29-3dd1e2c8f52e
conflicts: []
```

O arm foi aceito. Em **16:35:08.734 UTC**, a prova confirmou o waiter efetivo e a presença delegada. O shim PID 26832 não foi adotado nem contado como uma segunda sessão.

O CHAT da fixture não contém post intermediário entre PATH_SEED_OK e a resposta ao despertar. A adoção ocorreu pelo confirm, sem precisar de message_post para corrigir o vínculo.

### 4. Listening ocioso e despertar pela menção seguinte

**[Testado]** A espera efetiva ficou ativa e a leitura atualizada do painel mostrou **architect · listening**.

| Evento | Horário UTC |
| --- | --- |
| Fim do turno do principal | 16:34:53.607 |
| Captura de ociosidade | 16:35:49.718 |
| Ociosidade medida | **56.112 ms** |
| Menção seguinte, msg_34ca896de1064de6b1 | 16:35:49.730 |
| Novo turno no rollout | **16:35:54.516** |
| Post PATH_WAKE_OK, msg_18575f23b19844e79c | **16:36:10.591** |
| Fim do turno | 16:36:18.825 |

Na ociosidade: online/listening_delegated, busy=false, listening=true e **mcpLease=false**. A presença não dependia de uma chamada identificada recente.

O principal iniciou um novo turno cerca de **4,8 s** depois da menção e publicou o canário em cerca de **20,9 s**, sem nova entrada do usuário na TUI. Ao final, revogou a escuta. O estado tinha **zero cards de supervisão ativos, zero holds e zero delegações**.

## Limites e preparação

- **Escopo da versão:** prova real na 0.170.0, no modo no-daemon e no caminho do Copiar pedido. Não generalizo esse resultado a todas as versões ou a todos os modos.
- **Leitura visual:** os menus foram reabertos para consultar o estado atual. A prova não afirma atualização contínua de um menu mantido aberto. Não injetei dados no componente.
- **Espera:** a primeira execução do helper omitiu sandbox_permissions e terminou com token_missing, porque o processo restrito não leu o arquivo privado da bancada. O arquivo existia. Repeti somente o CLI da espera, mantendo a delegação armada, pelo fluxo normal de execução pontual aprovada com require_escalated. Não relaxei globalmente sandbox, ACL, hooks ou configuração.
- **Limite material:** o despertar e a identidade da cadeia real foram comprovados; o provisionamento de uma sandbox Windows nova para esse CODEX_HOME não foi certificado.
- O CLI da espera foi o entrypoint absoluto existente de mARC, com data-dir e daemon-url temporários explícitos e waitId obtido do arm, sem --session. Nenhum token foi colocado no argv. A exigência de PATH foi observada integralmente na abertura do **Codex**, que é o caminho sob teste.
- O supervisor e os processos Codex usados eram reais. Não usei executáveis substitutos chamados codex.exe, respostas de modelo simuladas ou processo falso de TUI.

## Validação e consumo

Classificação: **prova real aprovada nas quatro etapas**, com o limite pontual de execução da espera declarado. Não alterei código de produto ou executei Git. Não repeti typecheck/build/suíte completa: os **3487/3487** pertencem à entrega do dev e à revisão integrada, não a esta execução.

Totais observados nos rollouts privados, incluindo principal, helper e revisores automáticos expostos: **1.630.476 tokens de entrada**, dos quais **1.490.048 em cache**, e **8.308 de saída**. Incluem a tentativa inicial da espera. Não incluem a sessão atual do orquestrador nem custos não expostos nesses rollouts. Não inferi USD.

Principal gpt-6-luna; helper gpt-6.1-terra. O helper era de notificação, não desenvolvedor. Não despachei implementação.

## Configuração e limpeza

**[Testado]** O config.toml humano manteve o mesmo SHA-256 antes e depois:

```text
d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec
```

Não alterei PATH, configuração do humano ou instalações. Reusei a cópia privada de config/auth previamente autorizada, com ACL para usuário e SYSTEM, e histórico privado do Git Bash. A autenticação original permaneceu presente.

Principal e helper registraram task_complete antes de fechar a TUI. A TUI retornou normalmente ao prompt do Git Bash; encerrei a shell com exit, código 0. Fechei somente o navegador path0170 e o daemon temporário. A verificação final de identidades de processo, descendentes e comandos da fixture encontrou **zero processos remanescentes**. Nenhum processo foi encerrado por nome.

As cinco capturas já estavam preservadas no artefato antes de remover:

- C:/Users/junior/AppData/Local/Temp/marc-path-0170-20261119;
- C:/Projetos/marc/.tmp-marc-path-0170-20261119.

Foram apagados credenciais copiadas, histórico privado, scripts, rollouts, logs, estado do daemon e capturas brutas. Não houve host remote/socket nesta rodada. Não alterei artefatos alheios nem fechei a thread.

**Conclusão técnica:** a cadeia real do Git Bash/PATH foi exercitada na 0.170.0. A correção manteve a TUI online, bloqueou a menção prematura sem conflito, aceitou a própria escuta e entregou o despertar ocioso. O achado do caminho do humano está confirmado como corrigido no build testado.
