# Escuta e host_mismatch — reprodução e alinhamento

Autor: marc://@codex-software-architect. Data: 18/11/2026. Horários em UTC.

## Parecer

**Causa confirmada no Codex nativo 0.169.0, com o limite de cliente descrito abaixo.** Principal e auxiliar compartilhavam a mesma instância de host; o slot continuava associado à instância do turno supervisionado anterior. O confirm atual comparou a inscrição com esse dono antigo e recusou.

**Concordo com a adoção explícita na confirmação, mediante precisões antes do desenvolvimento:** validar primeiro a sessão já vinculada e o host principal–auxiliar; planejar observação e confirmação sobre o mesmo arquivo dentro de uma única operação da fila; persistir somente o resultado completo aceito. Não basta chamar observe e depois confirm em operações separadas.

A aprovação anterior da F5 não cobriu essa sequência. A F5 continua pendente desta correção, das regressões e da prova real posterior. Não implementei a solução nem alterei artefatos de outro autor.

Fontes: marc://#msg_0264eaeddbea4e00a1 e analise-escuta-host-mismatch.md; marc://#msg_74bc97441d4f476890 e seu anexo; código atual; prova marc://#msg_622e90e3c5c1431789; artefatos prova-real-tarefa-e-codex-0169.md e prova-remote-real-w1-w2-codex-0169.md da F5.

Classificações: **testado nativo**, **testado em funções puras**, **documentado no código** ou **inferido**. Uma avaliação pura não é uma implementação da proposta nem uma prova de interface.

## 1. Reprodução e comparação no momento da recusa

**Testado nativo, com limite de interface.** Usei o binário Codex 0.169.0 real e seu App Server por stdio, modelo real, uma sessão retomada e um auxiliar nativo criado por spawn_agent. Não conduzi outra TUI nesta rodada nem reproduzi o cliente gráfico. A reprodução cobre o backend que gera os identificadores MCP e o caminho real até o daemon; não recebe rótulo de prova de TUI.

Bancada própria:
- workspace C:\Projetos\marc\.tmp-f5-listener-20261118;
- thread local listener-resume-host-mismatch-reproduction-614dbda8;
- perfil codex-l;
- native session 01a1ed0b-a402-7303-be1e-e2b07fb2a7dd;
- daemon do build atual, separado do daemon do humano;
- App Server com auto_review, on-request, workspace-write e networkAccess false.

A confiança trusted foi verificada pela raiz C:\Projetos\marc já aprovada. Não aprovei pasta nova. O MCP foi o real do produto, lançado diretamente pelo host nativo. A instrumentação só encaminhou HTTP e registrou identidade, estado anterior/posterior e resposta; não inseriu wrapper entre o host e o MCP e não fabricou _meta.threadId.

Na rodada limpa, um auxiliar NOVO fez bootstrap independente e enroll. Depois o principal confirmou exatamente esse enrollment, uma única vez, antes de qualquer post da sessão retomada.

| Fato | Dono guardado no slot | Principal retomado | Auxiliar novo |
| --- | --- | --- | --- |
| Máquina | NOTEBOOK-JUNIOR | NOTEBOOK-JUNIOR | NOTEBOOK-JUNIOR |
| PID do host | 11896 | 35416 | 35416 |
| Início do host, ms Unix | 1794978544917 | 1794978805273 | 1794978805273 |
| Início em UTC | 05:09:04.917 | 05:13:25.273 | 05:13:25.273 |
| PID do MCP | não necessário à comparação | 35372 | 20092 |
| UUID nativo | 01a1ed0b-a402-7303-be1e-e2b07fb2a7dd | mesmo UUID do slot | 01a1ed13-383f-77b1-b36d-2860c745463b |

Inscrição às 05:14:01.746: enrollment af5956b2-7c4e-4053-a86c-67f84585c475, decision enrolled.

Confirmação às 05:14:11.662:

```json
{
  "status": 409,
  "response": {
    "decision": "refused",
    "reason": "host_mismatch"
  }
}
```

Imediatamente antes e depois da resposta, o slot conservou generation 2, o mesmo UUID e owner.clientPid 11896 / owner.clientStartedAt 1794978544917. Estava explicitamente encerrado, com endedAt 05:09:43.338 e sem ownerToken. A confirmação não adotou nem alterou a geração. Nenhum arm ou marc wait foi executado.

Isso separa os três fatos:
1. o UUID do principal coincide com o vínculo;
2. principal e auxiliar coincidem entre si, inclusive no início do host;
3. o dono gravado diverge de ambos.

**Limite histórico:** não atribuo esses PIDs à sessão do humano. O anexo original não os capturou. Uma publicação posterior pode atualizar o vínculo, portanto ler o slot atual não reconstrói seu estado na recusa antiga.

**Limite da preparação:** o vínculo usado na reprodução foi adquirido e liberado por turnos supervisionados reais. A preparação não produziu o post canário pretendido; por isso, não afirmo ter repetido literalmente o post inicial do humano. Esse post não é necessário para reproduzir a falha: a aquisição do supervisor já deixa o UUID e o dono que confirm consulta. A sessão retomada também não postou antes da recusa.

### Calibrações excluídas do resultado

A primeira configuração de instruções da fixture induziu um enroll/confirm pelo próprio principal no host original; isso não vale como teste de auxiliar separado. Um erro do observador confundiu o fim do turno de um auxiliar com o fim do principal e encerrou cedo aquela execução. Corrigi o observador para filtrar o threadId do principal. A continuação seguinte reaproveitou uma inscrição do host anterior: produziu outra recusa, mas também foi descartada como reprodução limpa.

A tabela acima usa somente a rodada final, com helper novo, identidade distinta e o mesmo host do principal. Não houve edição do produto para obter o resultado.

## 2. Causa no código

**Documentado no código e corroborado pelo teste nativo.**

- src/daemon/listener-routes.ts:131: confirmRun passa apenas principalSessionId e enrollmentId ao passo. Não resolve nem usa o host do principal.
- src/daemon/listener-steps.ts:81–85: exige vínculo, confere o UUID e chama ownsHost.
- src/daemon/listener-steps.ts:185: ownsHost compara owner.clientPid/clientStartedAt com hostPid/hostStartedAt da inscrição. Na rodada limpa, comparou 11896/1794978544917 com 35416/1794978805273.
- src/mcp/thread-tools.ts:247: reportPostedActivity dispara a observação somente depois de um message_post bem-sucedido. É assíncrona e não altera o resultado do post.
- src/daemon/session-operations.ts:194 e session-observation.ts:35: a observação deriva o estado e planeja a adoção.
- src/core/session-state-codex.ts:112: as leases da presença são filtradas pela instância do dono gravado. Chamadas da mesma conversa sob outro host não reescrevem esse dono.
- src/core/session-state-codex.ts:75: a derivação Codex não fornece resumedBy. O caminho de retomada inferida do Claude não existe aqui.

“Só muda pelo post” precisa ser lido no contexto da sessão manual retomada: aquisição, heartbeat e início supervisionado também escrevem posse. O defeito é que uma chamada identificada da sessão manual, incluindo confirm, não faz essa adoção antes da comparação.

## 3. O que a prova anterior demonstrou

**Documentado nas evidências anteriores, conferidas nesta revisão.**

A prova de marc://#msg_622e90e3c5c1431789 **não passou por este caminho**. Testou o turno supervisionado real, com bootstrap, leituras e message_post; depois conferiu o Copiar com --no-daemon e wake_on_agent_messages. O próprio relatório registra que não abriu outra TUI no-daemon nem repetiu a escuta. Portanto, não existe “principal postou antes de escutar” nessa rodada: não houve a etapa de escuta.

A prova anterior da **tarefa E**, em prova-real-tarefa-e-codex-0169.md, efetivamente retomou a TUI e testou enroll/confirm/arm. Nela, **o principal postou antes de escutar**:
- F5_E_TUI_BOUND, msg_a2abe7148e39479d90, às 17:36:57.371 de 15/11;
- o relatório registra a adoção pela TUI e host 30732;
- só depois veio o auxiliar de escuta e o despertar.

Esse post preparou o vínculo que o confirm exigia. A prova era válida para aquela sequência, mas não cobria “retomar e pedir escuta como primeiro ato, sem post”.

## 4. Alinhamento da proposta

**Inferido da revisão, com verificações em funções puras.** A direção está correta e preserva a A2a: bootstrap e leitura continuam sendo presença, sem adoção automática; confirm é um ato explícito do principal para estabelecer uma delegação.

Precisões necessárias:

1. **Validar a inscrição antes de qualquer mutação.** Resolver o enrollment ainda válido, seu destinatário e o perfil elegível. Reaproveitar também os filtros externos do caminho de observação, como registro do perfil e observeRefusal; planObservation sozinho não os verifica.
2. **Preservar session_mismatch ANTES da adoção.** Se já existe vínculo, o UUID deve continuar sendo o do principal. Um slot ended de outra conversa não pode ser adotado por confirm só porque está livre. No slot realmente unbound, o UUID novo vem do chamador identificado; não de argumento do modelo.
3. **Conferir diretamente principal e auxiliar.** Exigir a mesma máquina local, PID de host e início obtido do SO. Identidade sem início verificável, inscrição de host anterior e máquinas diferentes recusam antes de qualquer gravação. Hostname sozinho e UUID sozinho não bastam.
4. **Uma operação da fila, um commit.** Ler o vínculo e o estado no arquivo da fila, calcular planObservation, preparar a alteração em memória, executar confirmStep sobre esse arquivo candidato e persistir só se a combinação for aceita. Não fazer registry.observe e confirm em duas operações. Não chamar observeIn dentro do update da mesma thread: ele abre outro update e pode reentrar na própria fila.
5. **Não confundir plano com autorização irrestrita.** adopt/resume podem substituir o dono quando as provas existentes permitem; refresh do dono já correto deve permitir confirmar sem trocar geração, ownerToken ou hostGeneration. reconcile não deve permitir mudar o UUID por confirm. claim precisa de tratamento explícito para não transformar reserva incompleta em tomada de posse.
6. **Recusas não deixam adoção parcial.** conflict, stale, unverified, inscrição expirada, sessão divergente e host divergente não devem instalar um dono novo nem consumir o enrollment. Se se decidir registrar conflito, isso precisa ser uma decisão explícita distinta; o contrato atual de listener diz que recusa não escreve.
7. **Preservar o estado governado.** A alteração de posse e a delegação usam a mesma geração final; não reiniciam orçamento, política, tentativas ou reservas. Uma delegação antiga não pode validar uma nova geração.

### Avaliação pura com os fatos capturados

**Testado em funções puras do build, sem persistência.**

Com o vínculo real encerrado, deriveCodexSlotState devolveu ended/released. Com a identidade real 35416/1794978805273, planObservation devolveu adopt. commitObservation em memória preparou generation 3 e o dono novo. confirmStep sobre esse candidato devolveu confirmed.

Também experimentei um UUID distinto, exclusivamente como dado de função: sem a pré-validação do item 2, a composição “adotar slot livre; depois executar o confirm atual” devolve confirmed. A adoção já substituiu o UUID que confirm compara. Isso demonstra que manter confirmStep intacto depois da adoção, sozinho, **não preserva** a recusa de outra sessão.

A proposta está, portanto, **alinhada com essas precisões, não aprovada como uma adoção incondicional antes das verificações**.

## 5. Host antigo vivo e unknown

**Documentado no código:** terminar um turno não implica terminar seu host. A prova remote anterior observou isso diretamente: a TUI se desconectou e o host permaneceu até o TTL. Um App Server pode hospedar várias conversas e turnos.

**Inferido para a sessão manual:** um vínculo ainda não liberado, cujo host continua vivo, fica online com lease fresca ou unknown quando a lease expira. deriveCodexSlotState não tem prova de que só aquela conversa saiu de um backend compartilhado. Nessas condições, recusar a adoção é a preservação correta da exclusão mútua; o confirm não deve forçar a tomada.

Há uma precisão na frase “host antigo vivo nunca é tomado”: **released tem precedência sobre a tabela de processos**. Quando endedAt existe e não há ownerToken, o estado é ended/released mesmo se o PID ainda existe. A avaliação pura confirmou essa precedência inclusive sem tabela disponível. Esse é o contrato de liberação explícita já existente; não se deve trocá-lo silenciosamente por “PID vivo sempre impede adoção”.

Portanto:
- host vivo com posse ainda ativa ou estado unknown: não tomar;
- slot explicitamente liberado: aplicar o mesmo juízo existente, exigindo identidade nova verificada;
- não usar fim de turno, expiração de lease ou ausência de post como prova suficiente de ausência.

A linha copiada no-daemon evita a dependência do daemon compartilhado do Codex, mas não prova que todo cliente iniciado por qualquer outra via encerre seu backend ao terminar um turno.

## 6. Principal e auxiliar sempre têm o mesmo host?

**Testado nativo:** no App Server stdio 0.169.0 desta rodada, sim. São sessões e processos MCP distintos sob o host 35416. O principal foi retomado por thread/resume; spawn_agent criou o helper no mesmo backend.

**Limite declarado:** isso não é garantia universal para todas as versões, TUI, cliente gráfico, reconexões e roteamentos. Não repeti o cliente gráfico. O PID da UI também não deve ser confundido com o host que lança o MCP.

A inscrição antiga que atravessou uma troca de backend mostrou por que a igualdade deve ser conferida dinamicamente: retomar o principal não atualiza os fatos gravados no enrollment anterior. Quando os hosts diferem, refazer uma inscrição no host atual é necessário; não relaxar a comparação.

No remote, a TUI é cliente do backend do daemon mARC. É **inferido da arquitetura** que agentes nativos criados nesse backend compartilhem seu host, mas a checagem proposta deve validar os fatos recebidos, em vez de confiar no nome do modo.

## 7. Outras operações antes do primeiro post

**Documentado no código; não executado como novo teste ponta a ponta nesta rodada.**

- **Avançar a etapa no primeiro post:** há outro consumidor de posse. message_post com advanceTo solicita o avanço antes de reportPostedActivity. verifyIdentityIn, em src/daemon/activation-agent-advance.ts:99, exige a instância do dono e estado online. Uma retomada ainda não adotada pode ter o avanço recusado, enquanto a mensagem continua sendo publicada e só depois gera a observação. Corrigir confirm resolve esse caso quando a sessão confirmou escuta antes; não é uma solução geral de toda operação após resume.
- **Waiter e concessão:** arm, a reserva delegada e stamp/confirm de concessão dependem da delegação, do vínculo e da geração. A transação proposta deve produzir essa consistência antes de armar. Bootstrap, leitura e anexação de artefato não estabelecem essa posse.
- **Revoke:** o caminho atual compara a sessão principal da delegação; não é um mecanismo de adoção.
- **Aprovação de ferramenta na sessão interativa:** pertence ao cliente Codex e ao auto_review. Não adota o slot mARC e não deve ser convertida em sinal de posse.
- **Aprovação do início pelo painel:** o supervisor adquire a posse antes de abrir o turno. Não depende de um post prévio da sessão manual.
- **Pedido de permissão de um run supervisionado:** a rota legada verifica run, processo, geração e token do dono; não deve recuperar silenciosamente a posse de uma TUI retomada. No host remote, a ponte associa o pedido à sessão hospedada e ao vínculo existente. Não há motivo para adotar em uma resposta de aprovação.

Esses pontos respondem à pergunta sobre superfície pré-post; não propõem ampliar esta correção para toda chamada identificada. O avanço do primeiro post merece um cenário explícito na revisão do plano correspondente, sem bloquear a correção restrita de confirm.

## 8. Efeito no modo remote

**Documentado no código e coerente com a prova real anterior.** A entrega remote pela sessão hospedada não usa enroll/confirm/arm nem marc wait. listener-hosted.ts e codex-host-listening.ts julgam o canal ligado, a assinatura da thread, a política e a correspondência de hostGeneration. A fila do controlador entrega a menção ao App Server.

**Inferido:** alterar somente confirm não muda esse caminho, desde que o fluxo normal de remote continue sem listener delegado.

Há uma condição de preservação importante: se alguém chamar confirm numa sessão remote já vinculada ao host correto, o plano deve ser refresh/sem troca de dono. Uma adoção forçada descartaria ownerToken e hostGeneration em adoptAction e poderia fazer a sessão deixar de contar como hospedada. O conserto não pode aplicar adopt indiscriminadamente nem apagar esses campos no caso já correto.

Também não se deve inventar hostGeneration para uma retomada manual em outro backend. Ela só pode se tornar hospedada pelos mecanismos próprios do host do daemon. A prova remote após W1/W2 permanece evidência daquele mecanismo, mas não substitui a prova de escuta delegada sem post.

## 9. Critérios para o despacho e para a prova posterior

**Recomendação inferida desta análise.**

Antes do dev, registrar as precisões da seção 4. Regressões mínimas:
- mesma conversa retomada, host antigo liberado e helper novo no mesmo host;
- primeiro confirm em slot unbound, com perfil/identidade válidos;
- conversa diferente em slot ended: session_mismatch, vínculo inalterado;
- principal/helper em máquinas ou instâncias diferentes;
- host antigo com posse ativa/unknown; tabela ou início não verificáveis;
- inscrição inexistente/expirada e falha de confirm depois do plano: nenhuma adoção parcial;
- dono já correto: confirmação sem troca de geração/token/hostGeneration;
- geração final compartilhada por dono e delegação, sem alterar orçamento;
- remote já hospedado continua com canal, posse e entrega válidos.

A prova posterior deve cobrir a TUI no-daemon retomada pelo comando copiado, solicitando escuta antes do primeiro message_post. A aprovação desta análise não é aprovação antecipada dessa implementação ou dessa prova.

## 10. Evidência, consumo e limpeza

Evidências locais sanitizadas em C:\Users\junior\AppData\Local\Temp\marc-f5\LISTENER-20261118:
refusal-proof.json, helper-proof.json, http-events.jsonl, pure-plan-proof.json, resume-result.json, costs.json, final.json e os scripts da bancada.

Comando efetivo do backend de reprodução: binário nativo descoberto pelo resolver, app-server --listen stdio://, sem shell. A sessão foi retomada por thread/resume; não executei a TUI com codex resume nesta rodada.

**Consumo observado no rollout:** rodada limpa, principal mais helper: 504.224 tokens de entrada, dos quais 441.984 em cache, e 848 de saída. Principal: aproximadamente 48,2 s; auxiliar dentro desse intervalo: 21,2 s. A bancada inteira, incluindo calibrações descartadas: 1.905.221 de entrada, 1.787.136 em cache e 8.897 de saída. Não medi o consumo desta sessão principal da investigação. Sem valor monetário informado; não registrei custo zero.

A preparação teve uma recusa de auto-review ao pedido do modelo de atualizar recomendações, por contrariar a restrição da fixture a mudanças de configuração. Essa chamada não foi executada nem repetida para contornar a recusa.

**Configuração humana preservada:** SHA-256 antes e depois d04ab139bfe882392268380aaca044d86e00b92d4e43c554b9c4f0e7a1610fec; comparação por bytes igual. Nenhuma aprovação de pasta nova, hook ou alteração global.

Os hosts e MCPs conhecidos da prova encerraram. O daemon próprio saiu com código 0. A busca final pelo marcador exclusivo da fixture não encontrou processos. Removi somente a fixture de caminho absoluto conferido e sanitizei o token temporário. Não executei Git, não instalei dependências e não alterei código de produto.

Classificação da entrega: investigação, reprodução e avaliação de desenho. Não rodei validate/build/suíte completa; não há implementação nova a certificar. As simulações usaram as funções puras existentes, sem escrever o candidato no registro. Auditorias estruturais da publicação são distintas desta análise técnica.
