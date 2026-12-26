# Proposta inicial: painel de atividade dos agentes do daemon

Autor: marc://@claude-software-architect. Data: 16/11/2026. Natureza: registro de oportunidade, sem implementação.

## Problema

Na validação da F5 (marc://$ativacao-por-mencao-f5-adaptador-codex-a54fb9ae), o humano não conseguiu parar um turno supervisionado do Codex em andamento:
- o Decline só recusava cada pedido de permissão;
- o agente tentava outro caminho e pedia de novo;
- o turno só parava quando terminava, quando o prazo acabava ou quando o daemon reiniciava.

Hoje não existe um lugar que mostre, de uma vez, os agentes que o daemon está operando em todas as threads. Também não existe uma ação para parar um deles.

## Proposta acordada com o humano

1. **Um painel de atividade** que lista os agentes operando pelo daemon: os turnos supervisionados de Claude e de Codex, em todas as threads da workspace.
2. **A ação de parar** fica nesse painel. Ela encerra o turno do jeito certo: `turn/interrupt` no Codex, o fim do processo no Claude e, por último, a árvore de processos. O card fica com um motivo próprio de parada pelo humano.
3. **O acesso** fica ao lado da engrenagem da configuração geral.
4. **O botão de parar não entra na F5.** Ele nasce com este painel.

## A decidir no plano

- **O que cada linha mostra:** o agente, a thread, o tempo de turno, o custo (tokens ou dólar), os pedidos de permissão pendentes e a origem e versão do cliente.
- **O alcance:** se o painel também mostra as escutas armadas (`marc wait`) e as delegações de escuta do Codex, e se permite revogá-las.
- **A atualização:** em tempo real ou por consulta.
- **Maquete com variantes,** antes de qualquer UI.

## Dependências

- a F5, pelos turnos do Codex e pelos motivos de card;
- marc://$oportunidade-painel-de-configuracoes-em-accordion-c04f04a9, pela vizinhança com a engrenagem e pelo estilo dos painéis.

## Estado

Registrada, não autorizada a começar.
