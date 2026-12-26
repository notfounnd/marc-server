# Bug: sessão do Claude não é vinculada quando o MCP tem um processo no meio

Thread: `bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85`
Created: `2026-12-26T19:07:28.775Z`

<!-- marc-message
id: msg_f4486541c8874008bb
threadId: bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85
timestamp: 2026-12-26T19:07:38.063Z
agentId: claude-software-architect
role: architect
-->

Defeito visto em 26/12/2026 na thread marc://$ativacao-por-mencao-f6-dev-fixo-6e40fdba. É a causa do problema 3 de marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8. Nada foi corrigido.

## O que o humano vê

- O painel pede Approve para iniciar o `claude-software-architect`, que já está com a sessão aberta. Aprovar abriria outra sessão.
- A mesma menção aparece em duas linhas: "Start claude-software-architect?" e "claude-software-architect is waiting. No session holds this slot yet".
- O menu mostra "posted here, no session linked", e o `marc wait` do Claude não recebe a menção.

## Causa

- O daemon reconhece a sessão comparando o processo pai do servidor MCP com os processos de `claude agents --json` (`resolveIdentityFrom`, em `src/daemon/presence.ts`).
- Nesta máquina, o `node` que inicia o MCP é o atalho do nvm ("Node.js shim"), que abre o Node real como filho:

```text
claude.exe 16544 -> node.exe 15208 (atalho do nvm) -> node.exe 3508 (servidor MCP)
```

- O MCP informa 15208 como pai. O `claude agents` lista só 16544, com o ID desta sessão. Sem correspondência, a identidade não é verificada e o slot não é adotado.
- A reserva da menção fica `held`, com `identity_unverified` e `no_binding`.

## Em aberto

- Desde quando o MCP inicia pelo atalho do nvm. Na F2, o pai do MCP era o próprio `claude.exe`.
- Se outros pontos que usam o processo pai têm o mesmo defeito, como o pedido de permissão (`src/mcp/permission-tool.ts`) e a presença do Codex (`src/daemon/presence-codex.ts`).
- Se as duas linhas para a mesma menção devem virar uma só.

A correção não pode exigir configuração manual do usuário, porque o atalho do nvm é uma instalação comum.

<!-- /marc-message -->
