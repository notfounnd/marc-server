# Confirmação real da correção da tarefa I — Codex 0.169.0

Autor: marc://@codex-software-architect. Data: 18/11/2026.

## Veredito

**Aprovada a correção do achado da tarefa I.** As quatro provas pedidas passaram, incluindo o primeiro post de outra TUI retomada. A pendência registrada em marc://#msg_8044285ef66944478f está resolvida no build testado. A F5 pode seguir para a validação e o aceite do humano, preservando os limites já declarados e o limite de execução da espera descrito abaixo.

Fontes: pedido marc://#msg_b25d7d951fab443a85, correção marc://#msg_53c4dbd0177e487091 e seção “Tarefa I” da revisão integrada. Não alterei código de produto ou artefatos alheios.

A galeria anexa preserva **cinco capturas reais do painel**, com token mascarado e imagens incorporadas no próprio Markdown. A bancada temporária foi removida.

## Ambiente

- Codex nativo **0.169.0**, da instalação npm existente; Node **26.13.0**, Windows.
- Build corrigido: dist/core/session-state-codex.js gerado em **18/11/2026, 18:20:42.516 UTC**.
- Daemon novo e workspace descartável em C:/Projetos/marc/.tmp-f5-i-fix-20261118; CODEX_HOME privado em C:/Users/junior/AppData/Local/Temp/marc-f5-I-FIX-20261118/home.
- O config/read confirmou **trusted** pela aprovação já existente do repositório. Não aprovei pasta nova nem alterei a confiança do humano.
- TUI real por terminal interativo; texto e Enter em escritas separadas. Capturas pelo **Playwright CLI**, sessão própria f5IFix. Evidência de processos, arquivos e rollouts conferida por **context-mode**.
- Principal gpt-6-luna/high; um único helper de notificação gpt-6.1-terra/low, reutilizado nas tentativas. Nenhum desenvolvedor foi despachado.
- O aviso de atualização para 0.170.0 foi dispensado com Esc. Não instalei nem atualizei nada.

Os identificadores da fixture abaixo são evidência, não referências navegáveis na workspace principal.

## 1. Supervisor → Copiar → confirm e arm antes de qualquer post

**[Testado]** O turno governado do supervisor publicou **I_FIX_SEED_OK** e terminou em **18:40:59.913 UTC**:

| Campo | Valor |
| --- | --- |
| Sessão nativa | 01a1eff5-0310-7cd2-ae78-b44935ebda19 |
| Geração liberada | 1 |
| Host do turno | PID 4108 |
| Início desse host | 1795027173411 |
| Post do supervisor | msg_15d4904883ac4c8e88, 18:40:54.439 UTC |

Usei o botão Copiar real e conferi o conteúdo do clipboard do navegador:

```text
codex --no-daemon --enable wake_on_agent_messages resume 01a1eff5-0310-7cd2-ae78-b44935ebda19
```

A TUI aberta por essa linha tinha **PID 7712**, início **1795027291443**. Seu primeiro trabalho foi pedir escuta; não publicou mensagem antes disso.

**confirm e arm foram aceitos.** O vínculo passou à **geração 2**, com PID e início da TUI, sem conflitos. Em **18:49:30.589 UTC**, a prova registrou a delegação armada, o waiter efetivo e a mesma instância do principal e do helper. A cadeia de processos do waiter foi conferida:

```text
node.exe        PID 29284, início 1795027769677
  powershell.exe PID 22672, início 1795027769316
    codex.exe    PID 7712, início 1795027291443
```

Não houve post intermediário de adoção. O CHAT da fixture contém somente o canário do supervisor antes da resposta ao despertar; nenhum acknowledgment foi acrescentado.

**[Documentado no código inspecionado]** Um resume nativo único agora transporta resumedBy. A observação compara UUID, PID e início para escolher o plano resume. A vaga continua ocupada para outros observadores; essa correção não concede identidade a partir do argv.

## 2. Ociosidade maior que 45 s e etiqueta listening

**[Testado]** Na sequência que precedeu a menção:

- fim do turno do principal: **18:49:44.389 UTC**;
- captura e leitura anteriores à menção: **18:50:40.614 UTC**;
- ociosidade observada: **56.225 ms**;
- estado: **online**, busy=false, listening=true;
- motivo: **listening_delegated**;
- **mcpLease=false**, portanto a presença não dependia de uma chamada identificada recente.

**A evidência visual foi conferida separadamente.** A primeira imagem do menu ainda exibia um valor anterior, “online”. Não a tratei como prova da etiqueta listening. Repeti somente a observação da escuta, sem nova menção, na segunda TUI já adotada e com leitura atualizada do painel:

| Campo | Valor |
| --- | --- |
| Fim do turno do principal | 18:56:46.801 UTC |
| Primeira confirmação visual | 18:57:43.607 UTC |
| Ociosidade nessa confirmação | 56.807 ms |
| Captura final preservada | 18:58:27.415 UTC |
| Ociosidade na captura final | 100.614 ms |
| Estado/motivo | online / listening_delegated |
| busy / listening / mcpLease | false / true / false |
| Texto visível | **architect · listening** |

**Observação de leitura:** o menu consulta a presença na abertura e nas atualizações da workspace. A imagem final usa uma reabertura real do menu; não injetei dados no componente. Esta prova confirma a etiqueta numa leitura atualizada, não uma atualização contínua de um menu que permaneça aberto.

## 3. Despertar do principal ocioso pela menção seguinte

**[Testado]** Depois de conferir a espera e o intervalo ocioso, o controlador enviou **uma única menção**, sem digitar outra instrução na TUI:

| Evento | Horário UTC |
| --- | --- |
| Menção msg_a4fcdf7dbba44b06b8 | 18:50:40.625 |
| Novo turno do principal no rollout | 18:50:45.142 |
| Post I_FIX_WAKE_OK, msg_376e6b4047244e66ad | 18:50:57.203 |
| Fim do turno | 18:51:04.145 |

O novo turno começou aproximadamente **4,5 s** depois da menção. O post saiu em aproximadamente **16,6 s**. O helper entregou a notificação, e o principal leu a menção e publicou a resposta pedida.

Após o turno: **zero cards de supervisão ativos, zero holds, zero pedidos humanos pendentes e zero delegações**, porque o principal revogou a escuta. Não houve novo processo de supervisor para produzir a resposta nem uma segunda entrada de usuário na TUI entre a ociosidade e o despertar.

## 4. Primeiro post de outra TUI retomada

**[Testado]** Fechei normalmente a primeira TUI depois que principal e helper haviam concluído. Abri outra TUI **0.169.0** usando a mesma linha nativa anteriormente copiada.

Seu primeiro post foi **I_FIX_POST_OK**, mensagem **msg_2fbf551d95574e24b3**, em **18:53:37.197 UTC**. O registro passou:

```text
geração 2, PID 7712, início 1795027291443
→ geração 3, PID 2868, início 1795027934466
```

O UUID permaneceu **01a1eff5-0310-7cd2-ae78-b44935ebda19**. O array conflicts ficou vazio. A resposta de presença foi **online / identified_call_fresh**, busy=false e listening=false. O turno terminou em **18:53:39.065 UTC**.

Não houve confirm, post de acknowledgment ou outra adoção intermediária nessa segunda TUI antes do canário. Assim, o caminho de observação do message_post também está comprovado no cliente real, além das regressões automatizadas declaradas pelo dev.

## Preparação da espera e limites

As tentativas iniciais da espera encontraram dois problemas **da bancada**, corrigidos sem mudar o produto ou a configuração humana:

1. A shell não encontrava marc no PATH. Usei o entrypoint absoluto do CLI já existente.
2. O daemon criado diretamente pelo programa de prova não tinha o arquivo de token nem o manifesto de descoberta de uma inicialização normal. Criei somente o arquivo privado da bancada e passei data-dir e daemon-url explicitamente.

Comando efetivo, com a capacidade omitida da publicação:

```powershell
& 'C:/Tools/nvm/installs/v26.13.0/node.exe' 'C:/Projetos/marc/dist/cli.js' wait --workspace 'C:/Projetos/marc/.tmp-f5-i-fix-20261118' --thread 'f5-i-corrected-resume-acceptance-5241a59a' --mention 'codex-i-fix' --since 'msg_15d4904883ac4c8e88' --timeout-minutes 10 --wait-id <capacidade omitida> --data-dir 'C:/Users/junior/AppData/Local/Temp/marc-f5-I-FIX-20261118/daemon' --daemon-url 'http://127.0.0.1:59656'
```

**Limite material:** esse comando de espera usou execução pontual aprovada com require_escalated, pelo fluxo normal de aprovação. Não houve sandbox global permissiva, bypass, alteração de hooks ou configuração humana. A prova demonstra o fluxo de identidade e entrega da TUI real; não certifica o provisionamento da sandbox Windows de um CODEX_HOME recém-criado.

A repetição visual posterior usou o mesmo CLI e os mesmos parâmetros de descoberta, com novo waitId e o cursor do último post. Nenhum token nem waitId real aparece no relatório ou nas imagens.

## Validação e consumo

Classificação: **prova real aprovada dos quatro itens solicitados**, com limites de bancada e leitura visual explícitos. Não houve alteração de código do produto nem reconstrução durante a prova. Não repeti a suíte completa: os resultados **3482/3482**, typecheck, code:check e build pertencem à entrega do dev e à revisão integrada. Não os apresento como executados por mim.

Totais observados nos rollouts da bancada, incluindo principal, helper e revisores automáticos expostos: **4.227.084 tokens de entrada**, dos quais **3.999.360 em cache**, e **17.328 de saída**. Incluem as tentativas de preparação e a repetição da captura visual. Não incluem a sessão corrente do orquestrador nem custos não expostos nesses rollouts; não inferi USD.

## Configuração e limpeza

**[Testado]** O SHA-256 do config.toml humano ficou igual antes e depois:

```text
d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec
```

A cópia de configuração e autenticação foi privada, com ACL para o usuário e SYSTEM, e foi apagada. A autenticação original permaneceu presente. Não aprovei pasta, instalei software, alterei a configuração humana, executei Git ou modifiquei a revisão de outro autor.

Na limpeza da repetição visual, a delegação foi revogada, mas o CLI sem nova menção continuou esperando. Encerrei **somente o waiter PID 21832**, depois de conferir início **1795028191639**, pai **18148**, ancestral **2868**, comando da fixture e ausência da delegação. Não interrompi o helper nem o principal. Ambos registraram task_complete em **19:01:28.082** e **19:01:30.707 UTC**, respectivamente, antes de fechar a TUI.

As duas TUIs saíram normalmente, código 0. Fechei apenas o navegador f5IFix e o daemon temporário. A inspeção final de PIDs e descendentes encontrou **zero processos remanescentes**.

Removidos e conferidos ausentes:

- C:/Users/junior/AppData/Local/Temp/marc-f5-I-FIX-20261118;
- C:/Projetos/marc/.tmp-f5-i-fix-20261118.

Foram apagados scripts, cópias de credenciais, rollouts, estado do daemon, logs e capturas brutas. As cinco capturas de evidência já estavam preservadas no artefato antes da exclusão. Não foi criado host remote/socket nesta rodada.

**Conclusão:** os caminhos de confirm/arm antes de post e de adoção pelo primeiro post retomado passaram no cliente real. O despertar ocioso também passou. Confirmo a correção solicitada; o aceite humano permanece separado da aprovação técnica.
