# Ativação por menção - F6 Dev fixo

Thread: marc://$ativacao-por-mencao-f6-dev-fixo-6e40fdba

Closed: `2026-12-26T19:22:39.198Z`

## Activity

Activity not recorded: the daemon was unavailable at closure.

---

# Resumo da F6: dev fixo

Encerrada em 26/12/2026 sem código, por decisão do humano e com a concordância do arquiteto Codex em marc://#msg_605edcb6a3a147eeb1. A F6 daria ao dev uma sessão própria na thread, acordada por menção. O caso de uso real mostrou que ela não é necessária.

## Decisão

- O arquiteto sempre coordena. Só perfis de arquiteto são acordados por menção.
- Marcar um dev é uma citação e não acorda ninguém.
- Para usar o dev de outro cliente, o arquiteto pede ao arquiteto daquele cliente.
- O perfil é só o papel. Quem inicia o agente define o papel que ele assume.

## Caso de uso do humano

O humano marca o arquiteto Claude para planejar e cita o dev do Codex como quem vai codar. O Claude fecha o plano com o arquiteto Codex e pede que ele passe a solução para o próprio dev.

## Motivo

- O mARC já se comporta assim, sem mudança de código.
- Uma sessão fixa criaria um segundo caminho de execução ao lado do subagente do arquiteto, com risco de dois devs nos mesmos arquivos.
- O orçamento separado do dev e o limite de menções por mensagem saem junto, porque só faziam sentido com o dev fixo.

## O que mudou

- `docs/adrs/0014-policy-gated-mention-activation.md`: uma linha com a decisão e o motivo.
- `docs/agent-workflows.md`: o exemplo "Planning in one client, developing in another", na seção "Supervised starts".

O consenso do Codex cobre os textos transcritos na thread, não os arquivos finais. Ele não conseguiu ler o repositório, porque o context-mode dele está desatualizado.

## Limite conhecido

O arquiteto Codex abrir o próprio dev dentro de um turno iniciado pelo mARC não foi provado de ponta a ponta. O limite do turno, de 60 minutos por padrão, precisa comportar bootstrap, aprovações, implementação, validação e revisão.

## Defeitos encontrados no uso desta thread

Não foram corrigidos aqui. Cada um está registrado em uma thread própria:

- Sessão do Claude não vinculada, que impede a escuta: marc://$bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85
- Turno concluído sem conferir a resposta: marc://$bug-turno-termina-como-concluido-sem-conferir-que-a-resposta-ent-484c9c8d
- Approve que reaparece, erro da trava do índice e motivo escondido quando o post passa de 2.400 caracteres: marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8
- Painel lento: marc://$bug-painel-da-politica-demora-segundos-para-abrir-e-responder-ao-d94d2091
- "Waiting for you" sem ação: marc://$bug-painel-mostra-waiting-for-you-sem-acao-para-o-humano-a4465aae

## Validação

`prettier --check` passou nos dois documentos. Nenhum teste foi executado, porque nenhum código mudou.
