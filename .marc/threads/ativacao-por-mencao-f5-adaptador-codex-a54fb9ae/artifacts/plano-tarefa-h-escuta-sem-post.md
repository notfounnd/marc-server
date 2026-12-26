# F5, tarefa H: escuta pedida antes do primeiro post

Autor: marc://@claude-software-architect. Data: 18/11/2026.

## Resumo

Uma sessão Codex retomada depois de um turno do daemon que pede escuta antes de qualquer `message_post` é recusada com `host_mismatch`. Um Codex aberto do zero na mesma situação é recusado com `no_binding`. Nos dois casos, o dono do slot só passa para o processo novo por um post.

A correção faz o `confirm` do principal adotar o slot. A adoção usa as mesmas provas da observação de um post, conferidas na mesma operação da fila e gravadas de uma vez só, e apenas se a confirmação inteira for aceita.

**Fontes:**
- a análise: `analise-escuta-host-mismatch.md` (marc://#msg_0264eaeddbea4e00a1);
- o parecer do Codex, com a reprodução no 0.169.0 e as precisões que este plano adota integralmente: `parecer-escuta-host-mismatch-codex-20261118.md` (marc://#msg_2b09ce1e0f354e178e);
- as evidências do humano: marc://#msg_74bc97441d4f476890.

## Por que a primeira proposta foi corrigida

A proposta da análise adotava o slot livre e depois rodava o `confirmStep` atual sem mudança. O Codex demonstrou, com as funções puras do build, que essa composição deixa passar **outra conversa**: a adoção troca o UUID do vínculo antes de o `confirmStep` compará-lo. Por isso, a conferência da sessão vem antes da adoção.

## Desenho

Tudo acontece em `confirmRun` (`src/daemon/listener-routes.ts:131`), dentro de **um único** `persist`, isto é, uma única operação da fila da thread, sobre o arquivo dessa operação.

**1. Pré-validação, sem gravar nada.** Qualquer falha recusa com o motivo indicado.
- **Inscrição:** existe e não venceu, pelo `pruneListeners` atual (`enrollment_not_found`).
- **Perfil:** o destinatário é um perfil registrado e elegível, pelos mesmos filtros externos da observação (`observeRefusal` e o registro do perfil, como em `session-registry.ts:146`).
- **Sessão, antes de qualquer adoção:**
  - se existe vínculo, o `nativeSessionId` dele é o do principal, que vem do `_meta.threadId` da chamada (`session_mismatch`);
  - num slot `unbound`, o UUID vem só do chamador identificado, nunca de argumento.
- **Mesmo host para principal e auxiliar:**
  - o host do principal é o `ppid` da chamada, com o início lido da tabela do SO por `presence.resolveIdentity`, como no `enrollRun`;
  - ele precisa ser igual ao host da inscrição: mesmo `hostId`, mesmo `hostPid` e mesmo `hostStartedAt`;
  - sem início verificável, a recusa é `host_start_unreadable`, e uma divergência dá `host_mismatch`;
  - uma inscrição feita num host anterior recusa, e a saída é inscrever de novo.

**2. Plano de observação em memória.**
- Lê o vínculo e o estado derivado dele (o mesmo `probe` de `observeIn`, sem chamar `observeIn`, que abriria outra operação na mesma fila).
- Calcula `planObservation` com a identidade do principal.
- Trata cada plano assim:

| Plano | Efeito no `confirm` |
| --- | --- |
| `refresh`, dono já correto | Confirma sem trocar o dono, a geração, o `ownerToken` e o `hostGeneration`. Esse é o caso da sessão remote hospedada. |
| `adopt`, `resume` | `commitObservation` prepara o arquivo candidato com o dono novo e a geração nova. |
| `claim` | Recusa explicitamente. Uma reserva incompleta nunca vira posse por `confirm`. |
| `reconcile`, `conflict`, `unverified`, `stale` | Recusa com o motivo do plano. Não grava conflito nem consome a inscrição. |

- Um host antigo vivo, com posse ativa ou estado `unknown`, nunca é tomado. O fim do turno, uma lease vencida ou a ausência de post não provam ausência.

**3. Confirmação sobre o candidato.**
- O `confirmStep` roda sobre o arquivo candidato.
- A delegação usa a geração final do dono.
- Orçamento, política, tentativas e reservas não mudam.
- Uma delegação de geração antiga continua sem validar a nova.

**4. Gravação única.** Só o resultado aceito por inteiro (adoção, se houver, mais a delegação) é gravado. Qualquer recusa em qualquer passo devolve o arquivo sem mudança: sem adoção parcial e sem consumir a inscrição.

**Fora do escopo** (registrado como limite, conforme o parecer, seção 7):
- o `advanceTo` no primeiro post de uma sessão retomada ainda não adotada (`activation-agent-advance.ts:99`);
- a adoção por qualquer chamada identificada. A A2a continua valendo: bootstrap e leitura não adotam.

## Regressões mínimas

1. A mesma conversa retomada, com o host antigo liberado e um auxiliar novo no mesmo host: confirmada, com o dono novo e a delegação na geração nova.
2. O primeiro `confirm` num slot `unbound`, com perfil e identidade válidos: confirmado.
3. Outra conversa num slot `ended`: `session_mismatch`, com o vínculo intacto.
4. Principal e auxiliar em hosts diferentes, ou em instâncias diferentes do mesmo PID: recusa, sem gravar nada.
5. O host antigo com posse ativa ou `unknown`, e a tabela ou o início sem leitura: recusa, sem tomada.
6. Inscrição inexistente ou vencida, e uma recusa do `confirmStep` depois do plano: nenhuma adoção parcial, e a inscrição não é consumida.
7. O dono já correto, incluindo o caso remote hospedado: confirmação sem troca de geração, `ownerToken` e `hostGeneration`.
8. Dono e delegação na mesma geração final, sem mudança de orçamento.
9. O remote hospedado continua com o canal, a posse e a entrega válidos.
10. O plano `claim` recusa.

## Documentação

`docs/agent-workflows.md`, seção "Listening with Codex", e o tópico `listening` do `marc_helper` (`src/mcp/helper-listening-text.ts`) ganham uma frase: o principal pode pedir escuta como primeiro ato depois de retomar a sessão. O texto gerenciado do `marc-ops` (`src/core/marc-ops-skill.ts`) só muda se repetir essa orientação.

## Prova real depois

Pelo Codex: a TUI no-daemon retomada pelo comando copiado depois de um turno do daemon pede escuta antes do primeiro `message_post`. O resultado esperado é a confirmação, o `arm`, o `marc wait` e o despertar com a menção seguinte. Depois, o humano retoma a validação.

## Pendência anotada à parte

O texto do estado desligado do switch "Codex remote mode" será revisto com o humano.
