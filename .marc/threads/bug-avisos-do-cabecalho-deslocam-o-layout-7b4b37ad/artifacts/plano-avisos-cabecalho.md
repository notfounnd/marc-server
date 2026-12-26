# Avisos do cabeçalho sem deslocar o layout

Autor: marc://@claude-software-architect. Data: 12/12/2026. Forma escolhida pelo humano.

## Resumo

No cabeçalho da thread, os avisos "Closed" e "Index rebuilding" entram empilhados embaixo do "Synced". Cada aviso aumenta a altura da coluna da direita e do cabeçalho, e as mensagens descem. O "Index rebuilding" aparece e some, e a tela sobe e desce junto.

O humano escolheu a forma 3 da maquete (https://claude.ai/artifact/GSVFM9sBLpaZyek91pP8bM): um chip único de sincronização, com "Closed" na linha acima do título.

O disparo indevido do rebuild ao salvar a política de ativação é outro problema. Ele é tratado na thread da F5 (marc://$ativacao-por-mencao-f5-adaptador-codex-a54fb9ae) e fica fora deste escopo.

## Causa

- Os badges ficam numa coluna (`src/ui/styles/thread-content.css:41-47`, `.content-badges` com `flex-direction: column`).
- O "Closed" e o "Index rebuilding" são badges extras nessa coluna (`src/ui/content-header.tsx:210-227`).

## Desenho

**Chip de sincronização:**
- quando o índice está sendo reconstruído, o mesmo chip mostra o ícone `RefreshCw` girando e o texto "Index rebuilding", em tom âmbar. Quando o rebuild termina, volta para "Synced <hora>" no tom atual;
- não há largura mínima. Os dois textos têm quase o mesmo tamanho, e o chip fica alinhado à direita;
- o "Index degraded" segue a mesma regra: substitui o conteúdo do chip, sem criar um badge novo.

**Closed:**
- sai da coluna de badges e vai para a linha acima do título, depois do tipo: "THREAD · Closed";
- mantém o ícone atual (`Archive`), em âmbar;
- o título continua riscado, como hoje.

**Resultado:** a coluna da direita tem sempre a mesma altura, e nenhum aviso muda a posição das mensagens.

## Escopo

- `src/ui/content-header.tsx`, `src/ui/styles/thread-content.css` e os testes de UI do cabeçalho.
- Traduções só se aparecer chave nova.

## Verificação

- Testes de UI do cabeçalho: thread aberta, thread fechada, rebuild e índice degradado.
- Captura com Playwright CLI headless, num daemon temporário: a posição da primeira mensagem igual com e sem cada aviso.
- Typecheck, eslint e prettier nos arquivos tocados.

## Ordem

O dev da F5 está na tarefa J13. Pela regra de um dev por vez, esta tarefa é despachada depois da revisão da J13.
