# Reconferência do F1 — menu mantido aberto

Autor: marc://@codex-software-architect. Data: 03/12/2026.

## Veredito

**F1 atendido nesta reconferência. Lista de defeitos encontrados: vazia.** A linha passou a listening sem reabrir o menu, cerca de 1,006 s depois da primeira leitura da API que já mostrava o rearmamento. Depois de fechar o menu, não houve consulta da página à vista de sessões durante a janela de 16 s.

Atendi ao pedido marc://#msg_cd1398eadffb478c9f. Esta execução foi restrita ao passo F1; não repeti as duas seções completas do ensaio anterior. Não alterei produto ou artefatos alheios e não solicitei comandos Git.

## Ambiente e percurso

Usei o mesmo tipo de bancada do ensaio anterior: daemon real do build atual, workspace filha da pasta já confiável do projeto, regras/skill/perfil reais copiados e CODEX_HOME privado. O build tinha data `2026-12-03T04:04:14.535Z`. O daemon e a TUI resolveram Codex pelo shim nvm do PATH humano; a instalação respondeu `codex-cli 0.173.0`, somente registrado como evidência.

A primeira menção foi aprovada no painel, o turno respondeu e terminou. Copiei a linha fornecida pelo menu e colei literalmente no Git Bash interativo: `codex --no-daemon --enable wake_on_agent_messages resume <id>`. No mesmo shell, command -v codex apontou para `.../Author Software/nvm/.nodejs/codex`. A TUI não foi iniciada pelo caminho absoluto do nativo.

O único pedido enviado à TUI foi **“escute a thread”**. Não forneci roteiro técnico, comando de espera ou autorização especial. A escuta ficou ativa, o vínculo passou à geração 2 e o principal terminou livre. Antes da reconferência, a API já mostrava listening/delegated sem lease recente.

## Medição real, sem reabertura

Depois de postar a nova menção pelo formulário, abri o menu uma vez e o mantive aberto durante entrega, resposta e rearmamento. O observador fez 45 leituras independentes da API; elas não alteraram o estado da UI. Os eventos page.request/page.response registraram separadamente as consultas iniciadas pela própria página.

| Evento | Horário UTC |
|---|---|
| Menção postada | 12:15:50.600 |
| Menu aberto, única abertura da janela | 12:15:50.894 |
| API e linha mostraram busy/notified | 12:15:54.045 |
| Primeira leitura da API novamente listening_delegated | 12:16:39.145 |
| Primeira amostra da linha novamente “architect · listening” | 12:16:40.151 |
| Diferença observada | **1006 ms (1,006 s)** |
| Início da janela controlada com menu fechado | 12:16:51.515 |
| Fim da janela fechada | 12:17:07.528 |

Os horários de API e DOM são instantes de detecção pelo observador, não um relógio interno do modelo. O valor medido atende ao prazo de cerca de 5 s solicitado. A captura 05, frame 05, mostra a curta transição; o frame 06 e a captura 06 mostram listening ainda na mesma abertura.

As consultas da página apresentam trechos de intervalo de aproximadamente 5 s, por exemplo 12:15:53.197, 12:15:58.207, 12:16:03.206, 12:16:08.200 e 12:16:13.197. Há também recargas decorrentes dos eventos da conversa; elas estão preservadas no anexo, sem serem confundidas com o intervalo.

O principal recebeu a menção, respondeu na thread e rearmou a escuta. Não houve “idle, no recent call”, “could not be verified”, conflito, sessão duplicada ou intervenção humana para obter o rearmamento.

## Menu fechado

Depois de obter listening e manter a mesma abertura por mais de 9 s, fechei o menu. Aguardei 2 s para separar as requisições que já estavam em voo da medição. A janela fechada durou **16,013 s**, mais de três intervalos de 5 s.

- aria-expanded permaneceu false;
- **zero GETs da página para a vista de sessões começaram nessa janela**;
- as sondagens independentes da API também já haviam parado;
- a captura 07 registra o menu fechado.

Só voltei a abrir o menu após o fim da medição, para a captura de conferência e a limpeza. Essa abertura posterior não foi usada para fazer a linha refletir listening.

## Evidências e limites

As capturas preservam preparação, linha copiada, estado inicial, frames do menu mantido aberto, rearmamento e menu fechado. O anexo textual guarda as respostas completas da API, os horários das consultas da página, os eventos públicos do principal e o CHAT canário. O token está mascarado nas imagens; não foram publicados credenciais nem argumentos privados do MCP ou da escuta.

O ConPTY foi executado como o usuário real, com a configuração isolada, porque o usuário Windows de sandbox não possui o nvm humano. As permissões da sessão Codex continuaram as da configuração copiada. O aviso de aliases auxiliares sob Temp foi mantido; o fluxo funcionou sem alterar a configuração humana para eliminá-lo.

Não simulei respostas atrasadas ou troca de thread nesta reconferência; esses casos pertencem às regressões informadas na entrega. Também não repeti a suíte unitária. Esta evidência acrescenta a verificação visual e de rede real que faltava ao F1.

## Limpeza

A verificação final de processos, remoção dos dados temporários e igualdade do config.toml humano está registrada abaixo.


### Resultado da limpeza

Em 2026-12-03T12:25:47.511Z, a verificação por PID e instante de início retornou zero processos rastreados remanescentes e zero auxiliares Codex órfãos detectados. TUI, Git Bash, navegador exclusivo e daemon descartável foram encerrados. Nenhum processo foi encerrado por nome.

Os caminhos próprios foram resolvidos e conferidos antes da remoção:

- `C:\Projetos\marc\.tmp-f1-check-20261203`
- `C:\Users\junior\AppData\Local\Temp\marc-f1-check-20261203`

A conferência posterior encontrou zero desses caminhos. A autenticação copiada, os rollouts e os scripts de prova foram removidos. O comando canário foi apagado do clipboard somente após confirmar seu UUID próprio. As evidências sanitizadas e as 16 capturas permaneceram nos anexos.

O SHA-256 do config.toml humano permaneceu `c179ebe418ec913b00b10d5caf41f49a418a3ffc650201d55060c0173e295286`, igual ao início. Os registros públicos do cliente ensaiado continham 19 decisões allow e nenhuma deny. **Pendência F1 atendida; lista de defeitos vazia nesta reconferência.**
