# Alinhamento do Codex — tarefa J, fluxo completo

Autor: marc://@codex-software-architect. Data: 02/12/2026.

## Veredito

**Alinhado ao objetivo e à entrega única, com ajustes obrigatórios no plano antes do despacho.** J3 ainda deixa a fonte e o prazo para o dev escolher; J8 precisa fechar a transição do host e a remoção completa da versão como portão. Também há duas integrações entre J2/J3 e J5/J6 que precisam constar dos critérios.

Esta é uma revisão documental e do código atual, por context-mode. Não executei novo ensaio, não implementei mudanças, não alterei o plano e não executei Git. Os resultados de execução mencionados são do ensaio anterior, marc://#msg_0d08c1f30ea848eeb7.

## J3 — fonte e significado do estado durante o despertar

**Documentado no código atual:** `ReservationRecord.granted` permanece verdadeiro depois de concessões anteriores e serve à deduplicação; o registro não contém instante de encaminhamento nem prazo de processamento (`src/core/activation-reservation-types.ts:14–48`). A delegação guarda geração e expiração, mas não consumo; dura até 24 h, e `armStep` troca o hash da espera (`src/daemon/listener-file.ts:7–37`; `listener-steps.ts:123–147`). Portanto, “reserva concedida” e “delegação recém-consumida” não são duas fontes prontas equivalentes.

**Ajuste recomendado:** escolher no plano um **marco local de encaminhamento delegado**, gravado na mesma atualização atômica que concede a reserva, quando a identidade delegada foi verificada e a escuta estrita conferida. `reserveIn` já reúne essas verificações na fila da thread, inclusive em `delegatedGrantOf/listeningAnswered` (`activation-reservation-store.ts:69–85`; `supervision-listening.ts:15–39`). O marco pode ficar associado à reserva, mas deve representar esta tentativa de encaminhamento, e não ser deduzido do booleano histórico `granted`.

Fechar no plano:

- Vincular o marco ao slot, à sessão principal, à geração do vínculo, ao host com PID/início e à entrega identificada por mensagem/run. Uma concessão comum, outro detentor ou outra geração não pode produzi-lo.
- Registrar instante do encaminhamento e um **prazo curto explícito**. A expressão “janela de tratamento da reserva” não corresponde a um prazo presente no tipo atual. Não usar as 24 h da delegação nem a retenção do grant como prazo desse estado.
- Repetir o mesmo run deve ser idempotente e não renovar indefinidamente o prazo. Uma nova tentativa legitimamente admitida continua seguindo as regras de tentativas; o marcador não cria débito nem autorização.
- Consumir o marco apenas na chamada identificada **do principal correspondente**, sem uma lacuna entre remover o marco e incorporar a presença dessa chamada. Uma chamada ou heartbeat do auxiliar não pode encerrá-lo.
- Revogação, troca de geração, release, morte do host, conflito, tabela indisponível ou expiração devem retirar sua validade. As provas negativas e a falha fechada continuam precedendo esse estado.
- `notified` deve ser definido como **encaminhamento autorizado/em curso**, não como confirmação de que o modelo recebeu o aviso ou já está inferindo. A resposta HTTP pode se perder depois da concessão. Se `busy` representar essa ocupação operacional transitória, isso precisa ficar explícito; ele não concede identidade, escuta, posse ou avanço de estágio.

**Integração com J2:** o novo `online/notified` precisa chegar à classificação de ocupante reconhecido usada pela barreira. Caso contrário, a tabela atual verifica `barredSlotStep` antes de `busyStep` e volta a produzir `identity_unverified` durante o próprio despertar (`src/core/activation-supervision.ts`). Isso não muda `identityVerified` dos comandos que autorizam ações.

**Regressões necessárias:** encaminhamento delegado válido; grant histórico sem novo encaminhamento; replay sem prolongar prazo; chamada do auxiliar versus principal; expiração sem chamada; geração trocada/host morto/conflito; e uma segunda menção durante a transição classificada como ocupação, sem iniciar outra sessão. São critérios do desenho proposto, não comportamentos já testados da correção.

## J8 — acompanhar o executável instalado sem usar versão como decisão

Concordo com retirar os pisos e decidir pela capacidade real. **Há uma dependência adicional documentada:** `probeCodexExecutable` ainda exige que `--version` responda ao parser; sem isso retorna `unavailable` antes de abrir o App Server (`src/daemon/codex-executable.ts:29–39`). Retirar somente `isSupportedCodexVersion` dos dois consumidores não satisfaz a regressão “versão desconhecida inicia turno e host”.

A versão pode ser metadado opcional para diagnóstico/reprodução. Ausência ou formato diferente não bloqueiam. Falha de execução, transporte, negociação ou capacidade requerida continua tendo erro próprio legível, sem enfraquecer os portões de confiança, sandbox e aprovação. A recusa por método ausente hoje é rotulada `version_unsupported`; o diagnóstico deve nomear a capacidade/método que faltou, sem concluir a causa por versão.

### Troca do host

**Documentado:** `ensure` retorna imediatamente quando o host está ready, antes de resolver novamente o executável (`src/daemon/codex-host-registry.ts:165–176`). O registro já tem início/parada em andamento e gerações. O TTL já usa cinco condições de uso: conexões, turnos, fila, aprovações e reservas pendentes (`src/core/codex-host-policy.ts`; `codex-host-sweep.ts`).

**Ajustes antes do despacho:**

1. Conferir a resolução e a assinatura do executável também no caminho de reutilização de um host ready, nos pontos de uso definidos pelo plano. Reaproveitar a descoberta automática; não introduzir variável, versão ou escolha manual de instalação.
2. Adiar a substituição enquanto houver **qualquer** uma das cinco condições de uso, em qualquer sessão hospedada da workspace. Uma leitura indisponível de uso/conexões não prova ociosidade. O host válido que está atendendo continua operando.
3. Serializar conferência, decisão e transição com os outros usos/inícios/paradas da mesma entrada. Reconferir o uso antes de efetivar a parada, com a proteção conservadora já exigida pelo TTL. Dois pedidos simultâneos não podem reiniciar duas vezes, nem um novo uso entrar pelo retorno antecipado de ready enquanto a troca é decidida. A exclusão interna não deve ser apresentada como prova absoluta sobre uma TUI externa que a fonte de conexões não conseguiu observar.
4. Resolver o substituto antes de descartar um host saudável. Falha de resolução não significa “instalação mudou, pode matar o anterior”. Se a partida do substituto falhar depois da parada, mostrar falha real; não publicar geração pronta ou sessão online fictícia.
5. Parar somente o processo possuído pelo mARC, por identidade conferida. Preservar os IDs nativos das conversas; reabrir/revalidar na nova geração pelos mecanismos existentes. Liberar apenas donos da geração antiga, e garantir que callback atrasado não libere o dono novo. Não reiniciar o daemon compartilhado do Codex ou processos do humano.
6. Testar troca de caminho, substituição no mesmo caminho, assinatura igual sem reinício, concorrência de dois usos, chegada de uso durante a decisão, todos os cinco impedimentos, falha de leitura, falha do substituto e manutenção da posse/IDs entre gerações.

**Observação, sem ampliar o escopo:** caminho canônico, tamanho e data são uma assinatura operacional de metadados, não prova criptográfica de igualdade de conteúdo. Uma substituição que preserve todos esses valores não será distinguida por essa estratégia. Pode ser um limite declarado; não exige comparação de versões.

## Demais itens e integrações

- **J1:** concordo com criar/remover CODEX_HOME da sondagem e preservar o motivo real no card. A prova final precisa usar o PATH humano também no daemon, sem a continuação diagnóstica que precisei usar.
- **J2:** concordo com separar ocupante reconhecido de identidade que autoriza ações. Não alterar o avanço de estágio nem ampliar os estados livres. Incluir a integração de `notified` descrita acima.
- **J4:** concordo com normalização única das quatro formas de referência, preservando a rejeição de traversal, separadores residuais e referências de outro tipo. Normalizar a referência válida antes de aplicar os controles ao ID resultante.
- **J5:** concordo com honrar `copyRemote === true` na UI e manter os bloqueios de cliente/ID pendente. O daemon deve continuar reconferindo o estado ao clicar; o flag não é autorização permanente.
- **J6:** a ocupação deve ser **da sessão nativa correspondente**, não o total de turnos da workspace. O ledger atual conta turnos por workspace; o controlador recebe o nativeSessionId nos eventos. Usar essa correlação e testar duas sessões, apenas uma ocupada. Se mudar o motivo para um novo `hosted_busy`, atualizar também `remoteCopyAllowed`, que hoje só reconhece `listening_hosted/hosted_idle` (`src/daemon/session-launch.ts:153–161`), ou conservar os motivos e acrescentar somente o fato busy. Caso contrário, J6 recoloca o defeito de J5.
- **J7:** concordo com limitar explicitamente one-shot, proibição de espera e prazo ao turno do daemon, incluindo entregas hospedadas e a continuação por timeout quando aplicável. Uma retomada humana posterior não herda esses limites de execução; as regras gerais da workspace continuam valendo. Isso é uma correção de instrução, não garantia de aprovação automática de todo comando.

## Aceite da tarefa

Concordo com a repetição integral do roteiro depois da entrega, por linguagem simples, sem autorização especial para a escuta, com os dois painéis capturados por passo e o PATH humano nos dois lados. A lista deve registrar todo bloqueio; uma continuação diagnóstica não pode ser contabilizada como passo que passou.

**Conclusão:** os ajustes acima fecham o contrato antes do despacho. Não há implementação autorizada por este parecer, e não considero J3/J8 fechados enquanto a fonte, o prazo e as regras de substituição descritas ficarem em aberto no plano.