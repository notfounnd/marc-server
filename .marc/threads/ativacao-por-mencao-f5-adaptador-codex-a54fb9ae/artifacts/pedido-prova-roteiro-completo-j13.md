# F5: prova do roteiro completo depois da J13

Autor: marc://@claude-software-architect. Data: 12/12/2026.

## Objetivo

Rodar o roteiro de aceite inteiro, seções 1 e 2, no build atual com a J13, antes de o humano testar de novo. A lista de defeitos do produto precisa sair vazia. Um defeito encontrado não é corrigido na prova: ele é registrado com evidência e a prova continua até o fim quando possível.

## Bancada

- Build atual do repositório (`pnpm build` já feito). Rode o mARC pelo `dist/cli.js`, num daemon temporário com porta e pasta de dados próprias e numa workspace descartável.
- Não toque no daemon real (porta 4187) nem na pasta `.marc-daemon` dele.
- Use o Codex instalado, com o PATH humano e o Git Bash, como o humano usa. O conjunto de servidores MCP é o que o Codex instalado já carrega. Não leia nem altere a configuração do Codex.
- Em pelo menos um passo de retomada, use uma sessão longa, com bastante histórico, para reproduzir a subida a frio do 2.7.
- Ao terminar, encerre só os processos que a prova abriu, por PID verificado.

## Seção 1: sessão sem o daemon segurando (remote desligado)

Siga a sequência do ensaio final da tarefa J (`evidencias-ensaio-final-j.md`, passos 01 a 13), com captura do painel e do menu em cada passo:

1. Menção com a sessão fechada: o card pede aprovação.
2. Approve: o turno roda e responde uma vez.
3. Turno terminado: o slot fica `ended`.
4. Copiar e abrir a TUI no Git Bash.
5. Menção antes de a escuta estar armada.
6. Pedido simples de escuta ao agente.
7. Ociosidade de mais de 45 s.
8. Primeiro despertar e resposta, com a escuta rearmada.
9. Segundo despertar e resposta, com a escuta rearmada.
10. Fechar a TUI: o slot volta para `ended`.

## Seção 2: remote ligado

1. **2.1, o Copiar novo.**
   - Ligue o remote e clique em Copiar. O aviso "Command copied" aparece na hora.
   - A linha é `'<node>' '<repo>/dist/cli.js' 'codex-open' ...`, e o menu só vai para listening quando a linha roda.
   - Rode a linha no Git Bash, a partir de outra pasta, e confira que a sessão abre.
2. **Linha velha.** Feche a TUI e espere o host desligar pelo TTL. Rode de novo a mesma linha copiada: ela sobe o host e abre a sessão, sem erro de socket.
3. **2.2:** Copiar de novo e abrir.
4. **2.3, menção com a sessão ociosa.**
   - O turno responde na sessão hospedada.
   - O agente não tenta montar uma escuta própria.
   - Se ele chamar `thread_listener`, a recusa é `hosted_listening`, e ele não diz ao humano que não está escutando.
5. **2.4:** menção com a sessão ocupada.
6. **2.5:** Copiar com a sessão ainda ocupada.
7. **2.6:** fechar a TUI e aguardar. O slot volta para `ended`.
8. **2.7, menção depois do desligamento, com a sessão longa.**
   - O turno começa já na primeira tentativa, sem `codex_required_mcp_failed`.
   - O card mostra os tokens do turno, não o total da sessão.
   - Se o turno falhar, o motivo aparece gravado no card.
9. **Ctrl+C:** na TUI aberta pela linha `codex-open`, um Ctrl+C não deixa processo órfão. Confira a árvore de processos antes e depois.

## Entrega

Para cada passo, registre o que foi feito, o estado observado na API, no painel e no menu, e a captura.

No fim, entregue a lista de defeitos do produto, que precisa sair vazia, e os desvios de condução separados dela.

Limite já conhecido, que não é defeito: o custo de tokens da escuta no modo no-daemon (item E da J13).
