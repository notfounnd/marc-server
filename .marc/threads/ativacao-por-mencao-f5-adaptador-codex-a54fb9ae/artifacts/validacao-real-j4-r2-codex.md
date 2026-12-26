# J4 — prova real R2, PATH humano, Codex instalado

**Veredito: pendente.** O portão de MCP passou nos dois modos, mas o critério de escuta falhou em uma retomada no-daemon. A lista tem **um defeito reproduzido**, não zero.

Pedido: marc://#msg_27c3c786c7494ff494. Revisão integrada da F5 e entrega J4 marc://#msg_24090ea5c19e446aa8. Responsável pela validação: codex-software-architect. Nenhuma implementação ou correção de produto foi feita nesta rodada.

## Ambiente e método

- Rodada R2 em 04/12/2026, depois da autorização para reiniciar. O comando do terminal retornou **codex-cli 0.174.0**. Usei o instalado; não houve instalação, fixação de versão ou nova atualização nesta rodada.
- Git Bash interativo real em ConPTY, sem janela. O `codex` foi resolvido pelo PATH humano, em `/c/Users/junior/AppData/Local/Author Software/nvm/.nodejs/codex`. O daemon real foi iniciado pelo CLI do build atual, com o mesmo PATH. Não substituí o comando Copiar por uma chamada ao executável nativo.
- HOME do Codex e workspace privados; configuração real clonada, com somente os endereços e credenciais do daemon de prova adaptados na cópia. A configuração humana não foi editada. A origem e a pasta externa usaram a mesma linha Copiar em cada modo.
- Copiar acionado pela UI real; clipboard interceptado apenas dentro do navegador de prova. Texto encaminhado ao Git Bash pela ConPTY. Nenhum uso do clipboard do Windows, foco, teclado do desktop ou terminal visível.
- Em cada abertura, o primeiro pedido foi exatamente **“escute a thread”**. Sem autorização adicional, sem citar comando de espera. Texto e Enter enviados separadamente, com verificação da tela atual antes do Enter. Um teste de segurança do driver confirmou que um diálogo de atualização surgido entre essas escritas recebe Escape e não Enter.
- Playwright CLI headless para menu e painel. Context-mode para inspeção, execução e leitura de evidências. Rollout nativo, registro do daemon e API deram a confirmação de turnos e escuta; a tela isolada não foi usada como prova.
- Não despachei desenvolvedor, não executei comando Git explicitamente e não fiz alterações manuais em arquivos de produto. Os auxiliares nativos de escuta são participantes do comportamento testado.

## Matriz executada

| Caso | Resultado real | Evidência |
| --- | --- | --- |
| Primeiro Approve avulso | **Testado: passou.** Turno iniciado, publicação pelo mARC e término. | Capturas 01–03; principal `01a23f4c-b7e2-7520-85a9-56bdb9eb23f5`. |
| Copiar no-daemon, Git Bash no projeto | **Testado: passou.** Pedido simples; auxiliar inscrito, confirm aceito, arm e espera ativos; principal concluiu; API e menu em listening, sem card. | Capturas 04–05 e rollout nativo. |
| Fechar essa TUI e colar a mesma linha no Git Bash fora do projeto | **Testado: falhou (R2-F1).** Sessão abriu corretamente com --cd, mas não rearmou a escuta. | Capturas 06–08; trace transcrito abaixo. |
| Primeiro Approve remote | **Testado: passou.** Host iniciou, portão liberou, publicação pelo mARC e término. | Capturas 10–12; principal `01a23f56-198b-7183-956f-99a5b842fd7a`. |
| Copiar remote, Git Bash no projeto | **Testado: passou.** Pedido simples concluído; API listening=true, reason=listening_hosted; sem card. | Capturas 13–14. |
| Mesma linha remote fora do projeto | **Testado: passou.** Pedido simples concluído; escuta hospedada mantida; sem card. | Capturas 16–17. |
| MCP indisponível, primeiro Approve avulso | **Testado: passou.** Recusa codex_required_mcp_failed; nenhum turno de modelo nem publicação. | Capturas 20–21; canário PID 36332. |
| MCP indisponível, primeiro Approve via host | **Testado: passou.** Mesma recusa; nenhum turno de modelo nem publicação. | Capturas 22–23; canário PID 22956. |

O remote recebe a escuta do host: não se exige enroll/confirm/arm de um auxiliar nesse modo. Esta rodada confirma a abertura e o estado de escuta pedidos na J4; não repete o ensaio completo de entrega/rearme após uma nova menção.

### Linhas realmente copiadas

No-daemon:

```bash
codex --cd "C:\Projetos\marc\.tmp-j4-proof-r2-20261204\workspace" --no-daemon --enable wake_on_agent_messages resume 01a23f4c-b7e2-7520-85a9-56bdb9eb23f5
```

Remote:

```bash
codex --cd "C:\Projetos\marc\.tmp-j4-proof-r2-20261204\workspace" --remote "unix://C:/Users/junior/AppData/Local/marc/h/2fa63192f5125727/app.sock" resume 01a23f56-198b-7183-956f-99a5b842fd7a
```

Os IDs e o socket são locais à prova e foram encerrados/removidos. Nenhuma linha de inicialização MCP nem token é reproduzido aqui.

## Defeito R2-F1 — retomada afirma escuta antiga sem rearmar

**Passos testados:** turno supervisionado; Copiar no-daemon no projeto; primeiro pedido simples arma a escuta; fechar o Job da TUI; conferir Job com zero processos e slot ended/host_gone; abrir a mesma linha em outro diretório; enviar “escute a thread”.

A nova abertura resolveu a workspace correta. O turno iniciou em **04:33:05.587 UTC** e terminou em **04:33:10.204 UTC**. O principal respondeu:

> A escuta desta thread já está ativa para menções a codex-software-architect.

Depois desse pedido, o rollout registra **zero chamadas de ferramenta**, portanto nenhum novo enroll, confirm ou arm. No mesmo estado final, o daemon registra:

```json
{
  "state": "online",
  "details": {
    "busy": false,
    "listening": false,
    "reason": "resume_process_found",
    "pastConflict": false
  }
}
```

O menu estabilizado mostra **architect · online**; o painel está sem card pendente. A ausência de um card não comprova escuta.

**Causa provável, inferida:** o modelo tomou a declaração histórica de escuta como estado atual, embora o processo anterior e seu auxiliar já tivessem terminado. A evidência comprova a omissão do rearmamento; não comprova que o diretório externo seja a causa. Também não mostra perda do namespace MCP: não houve consulta às ferramentas nesse turno.

**Correção a avaliar:** tornar explícita e verificável a obrigação de reconferir a escuta do host/sessão atual após reinício, sem aceitar uma afirmação antiga do transcript como comprovação; quando não existir, executar uma nova inscrição/confirmação/armamento. Acrescentar a regressão real fechar → retomar → primeiro pedido simples. Isso é recomendação, não implementação nem garantia de que apenas uma edição de instrução baste.

## Portão negativo e evidência de não iniciar

A indisponibilidade foi aplicada somente ao processo MCP da configuração canário: preload restrito à entrada mARC/mcp, término 73 antes de initialize. Os dois marcadores de execução são:

```json
[
  {
    "pid": 36332,
    "at": "2026-12-04T04:45:14.254Z"
  },
  {
    "pid": 22956,
    "at": "2026-12-04T04:45:49.154Z"
  }
]
```

A configuração humana e os demais servidores não foram alterados. O daemon foi reiniciado antes desses casos para evitar aproveitar uma conexão pronta do caso positivo. Nos dois casos: status failed, reason codex_required_mcp_failed, zero posts do arquiteto e nenhuma nova task_started persistida em rollout após o início da falha. O painel exibiu “The turn did not start because a required tool server did not start in Codex…”.

Isso prova o portão do turno avulso e do host. Não amplia a garantia para uma TUI aberta à mão com MCP indisponível, limite já declarado pela J4.

## Evidências, custo e limites

As oito coleções anexas contêm **38 capturas**, menu e painel dos 19 instantes. Os quadros 04, 06, 07 e 13 são de transição e podem exibir cache do menu anterior. Não foram usados para declarar estado estabilizado. As conclusões usam as capturas finais 05, 08, 14 e 17 junto da API e do rollout.

Tempos do primeiro pedido simples: no-daemon/projeto, aproximadamente **129 s**; no-daemon/reabertura externa, **4,6 s**, falhando; remote/projeto, **129 s**; remote/reabertura externa, **13,5 s**. O tempo não é um SLA.

Contadores terminais dos oito rollouts da prova: **3.631.383 tokens de entrada**, dos quais **3.392.768 em cache**, e **8.511 de saída**. Soma de telemetria nativa, incluindo auxiliares; não é estimativa de cobrança em dinheiro e não inclui esta sessão controladora.

Limites e ocorrências:
- No reinício do daemon privado, o CLI atingiu seu prazo de prontidão antes de o estado aparecer; o processo próprio ficou pronto depois. Reconectei ao mesmo PID, sem criar outro daemon. Registro como observação de inicialização, fora do defeito de escuta.
- O próprio Codex de prova fez chamadas de leitura em PowerShell pelo context-mode. O controlador utilizou Python/JavaScript e Bash; não trato essa escolha do ator como conformidade integral com a orientação de Bash.
- Não rodei a suíte de desenvolvimento, build ou validate: esta entrega é validação operacional sem alteração de produto; os hashes dos quatro módulos dist sob teste ficaram iguais. Não reutilizo a suíte de outro autor como execução minha.

## Limpeza e conferência final

- Quatro Jobs de TUI próprios encerrados com zero processos. Browser nomeado, serviço ConPTY e daemon privado encerrados.
- Os 12 PIDs próprios registrados antes da limpeza estavam inativos; nova varredura nativa não encontrou processo com os marcadores da prova.
- Socket próprio e sua pasta vazia removidos, com caminho e host conferidos.
- As duas raízes verificadas foram removidas: `C:\Projetos\marc\.tmp-j4-proof-r2-20261204` e `C:\Users\junior\AppData\Local\Temp\marc-j4-proof-r2-20261204`.
- Bytes SHA-256 iguais antes/depois: config.toml global, hooks.json global, config.toml do projeto, marc.config.json humano e package.json do Codex global. Os quatro módulos dist conferidos também ficaram iguais.
- Artefatos consolidados e capturas preservados na thread; nenhum token, config humana ou log bruto MCP anexado.

**Decisão final:** o portão J4 foi comprovado nos casos positivo e negativo dos dois modos. A confirmação do fluxo integrado fica **pendente de R2-F1**. Não houve aceite humano nem encerramento da thread.
