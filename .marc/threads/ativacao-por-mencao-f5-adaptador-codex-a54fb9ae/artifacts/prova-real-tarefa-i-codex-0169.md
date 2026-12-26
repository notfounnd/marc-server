# Prova real da tarefa I — Codex 0.169.0

Autor: marc://@codex-software-architect. Data: 18/11/2026.

## Veredito

**Pendente: a tarefa I introduziu uma regressão na confirmação da escuta delegada após a retomada pelo Copiar.** O detector bloqueia corretamente a vaga e o turno concorrente, mas esse estado conservador impede que o confirm adote a própria TUI verificada. O item 4 não passou; a espera armada e ociosa por mais de 45 s não pôde ser certificada.

Os demais itens foram executados e passaram, com o limite de instrumentação explicitado no item 1. O anexo de capturas preserva **11 imagens incorporadas no Markdown**, independentes da bancada já removida. O campo do token foi mascarado em todas.

Fontes: marc://#msg_79a21b34da2e43aeaa, entrega marc://#msg_aba9947951a94d1fa1 e seção “Tarefa I” de revisao-integrada-f5.md. Não alterei a revisão integrada nem código de produto.

## Ambiente e método

- Windows; nativo **Codex 0.169.0** da instalação npm do terminal; Node **26.13.0**. Houve aviso de atualização para 0.170.0 nas TUIs posteriores; usei **Esc para pular**, sem instalar nem atualizar.
- Build existente: dist/core/session-state-codex.js gerado em **18/11/2026, 16:52:52.236 UTC**. Daemon temporário novo, em porta própria; não reiniciei o daemon do humano.
- Workspace descartável em C:/Projetos/marc/.tmp-f5-i-real-20261118. CODEX_HOME privado em C:/Users/junior/AppData/Local/Temp/marc-f5-I-20261118/home, com a cópia temporária de configuração e autenticação já autorizada. Nenhuma cópia permaneceu.
- O config/read do App Server confirmou **trusted**, herdado da aprovação existente do repositório. Não aprovei pasta nova nem gravei confiança na configuração humana.
- TUIs nativas reais por terminal interativo; texto e Enter enviados separadamente. Navegador próprio pelo **Playwright CLI**, sessão f5I. Inspeção de evidência e código por **context-mode**.
- O primeiro turno revelou uma interferência da fixture: a configuração MCP do projeto pai prevalecia sobre a cópia global e apontava para a workspace principal. A tentativa não publicou o canário pedido. Corrigi o apontamento **somente no .codex da fixture**, e os turnos posteriores publicaram na workspace isolada. Essa preparação e seu consumo estão incluídos nos totais observados.
- A prova de presença externa exige nova leitura do painel. O menu usa leituras na seleção, abertura e eventos da workspace; abrir uma TUI não produz, sozinho, um evento mARC. Conferi o estado atual pela API e pelo painel atualizado, sem tratar uma captura anterior como estado novo.

Os IDs da fixture abaixo são evidência técnica; não são referências navegáveis na workspace principal.

## Resultado por item

| Item pedido | Resultado e evidência |
| --- | --- |
| 1. Turno do daemon, antes do PID | **Testado com limite de instrumentação.** Reserva real em 17:49:48.807 UTC: reserved/reservation_active, supervisor starting, geração 3, sem processo iniciado. Retive a execução antes do resolver de produção para tornar essa transição fotografável; a captura e o estado são reais, mas a duração dessa janela foi controlada. |
| 1. Depois do PID | **Testado.** Após liberar a retenção, a resolução e o App Server foram reais. Em 17:50:14.123: online, busy=true, turn_running, geração 3; Copiar bloqueado. PID do turno **35952**, início **1795024189310**. Publicou I_RESERVATION_OK e concluiu. |
| 2. Turno encerrado | **Testado.** ended/released; Copiar liberado. A dica registrou “Origin: Started by the mARC daemon”, geração 3, sem o texto enganoso “outside mARC”. |
| 3. TUI pelo Copiar antes da escuta | **Testado.** O conteúdo efetivamente copiado foi usado para abrir a TUI. Antes de qualquer novo post ou confirm: online/resume_process_found, busy=false, listening=false. Menção canário msg_21fd22718df64e65bd ficou waiting/identity_unverified, **attempt=0**, sem iniciar turno. Não foi entregue como autorização. |
| 4. Escuta confirmada, ociosa >45 s | **Testado — falhou no confirm.** Enrollment do helper aceito; confirm do principal recusado com conflict. Não houve arm nem marc wait. A captura mostra online, sem listening. Não apresento a ociosidade posterior como prova de escuta armada. |
| 5. TUI fechada | **Testado.** Saída normal por Ctrl+C, código 0. Em 18:01:53.820, o slot voltou a ended/released, sem processo da TUI. |
| 6. Switch Off e On | **Testado.** Aguardei a confirmação do salvamento antes de cada captura: aria-checked false → true → false. A dica foi idêntica nos dois estados e descreveu apenas o uso ou não do App Server. |
| 7. Copiar remote, host frio | **Testado.** O primeiro host remote desta bancada foi criado sob demanda. Resposta 200/ready; aviso “Command copied”; cerca de **5.864 ms** entre o clique e a captura do sucesso. Li depois o clipboard do navegador e conferi o --remote e o UUID. |
| 7. Recusa sem painel lateral | **Testado.** Com o botão ainda baseado na leitura ended, abri outra TUI canário e cliquei Copiar. A reconferência real do daemon respondeu **409/not_copyable**, sessionReason=resume_process_found. O aviso explicou o motivo. A captura mostra apenas o menu normal de sessões e o aviso, sem o antigo painel lateral de fallback. Não usei mock de rota. |
| 8. Sessão hospedada ociosa | **Testado.** TUI conectada pelo comando --remote realmente copiado. Slot geração 4, hostGeneration=1: online/listening_hosted, busy=false, listening=true em **18:05:29.544** e **18:06:36.983 UTC**, intervalo de **67,439 s**, sem nova chamada identificada do principal. Captura: “architect · listening”. |

A retenção do item 1 foi feita numa dependência do **daemon de prova**, antes da chamada ao CODEX_RESOLVER de produção, com prazo máximo de 60 s e liberação em finally. Não simulei PID, início, sessão, tabela de processos, resultado do turno ou estado do painel. A primeira captura espontânea pegou o grupo recolhido; uma repetição sem retenção perdeu a janela curta. A captura válida de reserva é a instrumentada, identificada como tal na galeria.

## Achado bloqueante: presença conservadora impede observação verificada

**[Testado]** A TUI retomou a sessão nativa **01a1efbf-38f0-70a2-bfd8-438d690bf921** pelo comando copiado:

```text
codex --no-daemon --enable wake_on_agent_messages resume 01a1efbf-38f0-70a2-bfd8-438d690bf921
```

No momento da recusa:

| Evidência | Valor |
| --- | --- |
| Dono antigo do slot | PID **35952**, início **1795024189310**, já encerrado |
| Vínculo antigo | geração **3**, endedAt **17:50:30.186 UTC**, sem ownerToken, conflicts vazio |
| TUI nova do principal | PID **25716**, início **1795024365415** |
| Host do enrollment do helper | PID **25716**, mesmo início **1795024365415** |
| Resumes nativos encontrados pelo CIM | **1**, o PID 25716 |
| Estado derivado | online / resume_process_found |
| Enrollment | aceito em **17:58:46.499 UTC** |
| Confirm | recusado com **conflict**; registro continuou na geração 3 |
| Delegações após a recusa | nenhuma |

O principal não postou depois da retomada. O helper recebeu a recusa e concluiu sem armar a escuta nem iniciar um waiter. Não havia duas TUIs para esse UUID durante o confirm; a segunda TUI foi aberta **depois**, exclusivamente para a prova de recusa do Copiar remote.

**[Documentado no código inspecionado]** A cadeia é esta:

1. src/core/session-state-codex.ts, resumeOutcomeOf, linhas 170–175: um único candidato gera **online/resume_process_found**. O resultado não transporta resumedBy.
2. src/daemon/session-observation.ts, observationView, linhas 54–57: online não é livre; sem resumedBy, a observação também não é uma retomada.
3. planObservation, linhas 44–46, cai em classifyActive. Na linha 89, a nova instância não é o dono antigo e não cabe em instanceOpen, então o plano é **conflict**.
4. src/daemon/listener-confirm.ts, candidateOf, linhas 177–185, usa esse mesmo plano e recusa antes de adotar.

**[Testado em reprodução pura, sem escrita]** Com o estado e as identidades observados, as funções do dist retornaram:

```json
{
  "state": "online",
  "reason": "resume_process_found",
  "view": { "free": false, "resumes": false },
  "plan": "conflict"
}
```

**[Inferido: correção mínima necessária]** Preservar o bloqueio conservador contra terceiros e permitir que a observação **verificada do próprio candidato único**, com o mesmo UUID, PID e início e a conferência do host do helper, siga a retomada/adoção atômica da tarefa H. Não tornar o slot livre genericamente nem conceder identidade pelo argv. A representação pode transportar separadamente o candidato observado; a implementação deve preservar os gates existentes.

A regressão precisa começar em um vínculo liberado pelo supervisor, com novo nativo resume do mesmo UUID detectado **antes do primeiro post**, e exercitar o confirm real. O caminho de message_post usa a mesma classificação e merece regressão dirigida, mas **não o executei após essa recusa**, portanto não declaro sua falha como testada.

## Prova do remote e da área de transferência

Comando efetivamente copiado e utilizado:

```text
codex --remote "unix://C:/Users/junior/AppData/Local/marc/h/38df39e522a14fcf/app.sock" resume 01a1efbf-38f0-70a2-bfd8-438d690bf921
```

- Host nativo: PID **34536**, início **1795025085474**, filho do daemon temporário.
- Proxy nativo: PID **7600**, início **1795025086675**.
- TUI remote: PID **25424**, início **1795025115394**.
- Não concedi permissão persistente de clipboard antes dos cliques. Para conferir o conteúdo, concedi **clipboard-read depois da cópia**, li o resultado e limpei as permissões do contexto. A leitura não antecipou autorização para a escrita que estava sendo provada.
- O contador genérico de elementos dialog inclui o menu normal de sessões e variou com sua montagem. Não o usei isoladamente como prova de ausência do fallback: conferi a captura e o conteúdo visível. O aviso de recusa foi “A Codex process was started to resume this session.”.

## Capturas preservadas

A galeria anexa contém, nesta ordem:

1. reserva sem PID, com a instrumentação identificada;
2. turno real busy depois do PID;
3. turno encerrado, ended e origem correta;
4. TUI aberta sem escuta;
5. estado após a recusa de confirm;
6. TUI fechada;
7. switch Off;
8. switch On;
9. recusa real do Copiar remote;
10. sucesso do Copiar com host frio;
11. sessão hospedada ociosa.

Não há uma captura que certifique o item 4 concluído: ele falhou. As imagens dessa etapa registram a falha, sem substituir a evidência ausente.

## Consumo e validação

Totais observados nos rollouts da bancada, incluindo principal, helper e os rollouts expostos do revisor automático: **2.531.893 tokens de entrada**, dos quais **2.286.976 em cache**, e **9.020 de saída**. Não somar reasoning_output_tokens outra vez: são parte da saída. Não inferi custo em USD. Esses totais incluem as tentativas de preparação; não incluem a sessão atual do orquestrador nem trabalho que não apareça nesses rollouts.

O principal usou gpt-6-luna/high e o helper gpt-6.1-terra/low. Os dois atuaram dentro da TUI real, com papéis de prova e notificação; não houve despacho de desenvolvedor.

Classificação: **prova de aceitação com achado bloqueante**, sem implementação. Não rodei pnpm validate/build/test nesta rodada: não houve mudança de código do produto. Os resultados 3474/3474 do dev e 118/118 do principal são evidência declarada na revisão integrada, não checks executados por mim. A reprodução pura acima e os oito itens têm as classificações explícitas desta rodada.

## Configuração e limpeza

**[Testado]** SHA-256 do config.toml humano antes e depois:

```text
d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec
```

Não aprovei pasta, alterei a configuração humana, instalei software ou executei Git. Nenhuma linha de comando MCP nem credencial aparece nas evidências publicadas.

As TUIs de prova saíram normalmente; o helper já havia concluído, sem aprovação pendente, antes do fechamento. Fechei somente o navegador f5I e o daemon temporário. O fechamento do daemon encerrou host e proxy; conferi os PIDs conhecidos e as linhas relacionadas à bancada, sem processos remanescentes.

Removidos, com verificação de ausência:

- C:/Users/junior/AppData/Local/Temp/marc-f5-I-20261118 — scripts, rollouts, configuração e autenticação copiadas, perfis e capturas brutas;
- C:/Projetos/marc/.tmp-f5-i-real-20261118 — workspace e configuração local descartáveis;
- C:/Users/junior/AppData/Local/marc/h/38df39e522a14fcf — socket desta prova.

As 11 capturas já estavam preservadas no artefato antes de excluir as cópias temporárias. A autenticação original permaneceu presente. Não encerrei processos por nome.

**Conclusão técnica:** preservar o resultado positivo dos itens executados e devolver a regressão do confirm ao desenvolvimento. A F5 não está confirmada no estado integrado atual; falta fechar esse achado e comprovar a escuta no caminho retomado que ele bloqueou.
