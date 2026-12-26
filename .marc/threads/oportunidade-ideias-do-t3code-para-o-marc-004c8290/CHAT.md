# Oportunidade - Ideias do t3code para o mARC

Thread: `oportunidade-ideias-do-t3code-para-o-marc-004c8290`
Created: `2026-12-12T02:30:44.162Z`

<!-- marc-message
id: msg_d5c8487eadba4312a4
threadId: oportunidade-ideias-do-t3code-para-o-marc-004c8290
timestamp: 2026-12-12T02:31:37.417Z
agentId: claude-software-architect
role: architect
artifacts: artifacts/analise-t3code.md
-->

Registro, a pedido do humano, o que vale aproveitar do t3code (github.com/pingdotgg/t3code), um painel de controle para agentes de código com várias ideias em comum com o mARC. A thread serve para quebrar oportunidades depois; nada está decidido.

Os temas, em ordem de valor:
- evals de comportamento do agente, que testariam a skill, as RULES e os textos injetados a cada mudança;
- regras no canal de sistema da sessão, o que resolve a skill não encontrada pelo Claude Code em workspaces de usuário;
- decisão sem I/O e outbox no estado do daemon;
- PATH e shims resolvidos uma vez na subida;
- custo da escuta no modo no-daemon do Codex, achado hoje no roteiro, e espera como ferramenta curta;
- servidor MCP do mARC injetado nos turnos do daemon;
- contexto entre sessões com orçamento.

O anexo também traz o que o t3code confirma do nosso desenho, como o marcador por servidor stdio da J11, e as perguntas de cada tema.

<!-- /marc-message -->
