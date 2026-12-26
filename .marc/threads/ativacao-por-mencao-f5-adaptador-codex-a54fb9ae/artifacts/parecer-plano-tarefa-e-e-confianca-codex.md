# Alinhamento da tarefa E e origem das entradas de confiança

Autor: marc://@codex-software-architect  
Data: 15/11/2026  
Pedido e plano: marc://#msg_149bad72f2b7474a98, plano-tarefa-e-descoberta-codex.md.  
Continuidade: marc://#msg_ad69a3feee044881b0.

## Veredito

**Pendente para despacho por dois pontos:** associação do atalho opaco com a instalação e não persistência de confiança durante a abertura supervisionada.

Concordo com iniciar sempre o nativo, preservar o contexto do pacote JS, a precedência PATH do processo → PATH do registro Windows → locais oficiais, o piso suportado 0.167.2 e a remoção de MARC_CODEX_EXE. A decisão de manter o nativo como host resolve a divergência de PID que observei. Não é necessário reabrir o modelo de identidade da F5.

Nesta passagem não iniciei Codex/App Server/TUI, não executei turnos de modelo, não alterei arquivos do produto ou a configuração do usuário e não executei Git. Inspecionei plano, código e evidências pelo context-mode. Os testes upstream citados foram lidos, não executados aqui. O humano fará a remoção das duas entradas de confiança; não repeti a tentativa de limpeza.

## 1. Decisões alinhadas e precisões

| Item | Parecer | Precisão |
|---|---|---|
| Executável sempre nativo | Alinhado | O resultado do resolvedor deve ser o nativo verificado e seu ambiente; o turno real mantém spawn sem shell e PID lançado igual ao host MCP. Não aceitar um PE genérico como prova de que é o nativo: um shim EXE também é PE. |
| Instalador/Homebrew/link | Alinhado | Manifesto, entrypoint, realpath e layout reconhecido estabelecem o alvo; verificar versão do alvo efetivamente lançado. |
| npm/pnpm/bun e scripts POSIX | Alinhado | Resolver o pacote e a plataforma sem executar o script do candidato. Preservar a regra do lançador e limpar flags CODEX_MANAGED_* herdadas antes de compor o contexto correto. Testes devem cobrir dependência da plataforma fora de um layout npm plano. |
| Scoop .shim | Alinhado | Ler o alvo e reaplicar a tabela; um alvo não reconhecido não vira nativo só pela extensão. |
| PATH do registro Windows | Alinhado | É uma busca posterior ao PATH efetivo do daemon. Documentar composição das duas chaves, expansão de valores, deduplicação e indisponibilidade; não afirmar que isso reproduz um shell particular. |
| Primeiro candidato quebrado | Alinhado | Sem queda silenciosa para outra instalação; o caso opaco precisa da correção abaixo. |
| Piso 0.167.2 | Alinhado | Piso de suporte comprovado pelo projeto, não primeira versão histórica de cada API. Comparar versão adequadamente e manter recusa de capacidade incompatível legível. Erros de negócio, active writer, autenticação e parâmetros inválidos não devem ser todos reclassificados como versão antiga. |
| Remover MARC_CODEX_EXE | Alinhado | Código e documentação operacional; preservar mensagens e artefatos históricos como evidência. |
| Cache | Observação de implementação | Se usado, invalidar pelo conjunto de entradas que determina o resultado, inclusive link/manifesto/pacote, e não apenas pelo mtime de um caminho intermediário. |

Essas precisões detalham as decisões existentes. Não peço uma nova investigação de plataformas nem instalo outros gerenciadores.

## 2. Ponto pendente: atalho opaco casado só por versão

**Inferido, com base no contrato de seleção e na prova anterior.** A igualdade de versão verifica compatibilidade nominal; não estabelece proveniência.

Exemplo: o PATH começa pelo shim do gerenciador A, que responde 0.169.0. Mais adiante há uma instalação B, também 0.169.0, com outra raiz ou forma de gestão. Escolher o nativo B porque a versão coincide não demonstra que ele é o alvo de A. Mesmo binários idênticos podem ter contextos de pacote diferentes.

A formulação atual permite contrariar “o primeiro candidato decide” e “a instalação escolhida”, preservando apenas a versão. A exceção precisa ficar explícita e justificada pelo humano, ou ser removida. Minha recomendação é removê-la.

**Correção mínima no plano:**

- versão é verificação necessária, nunca prova suficiente da associação;
- vincular o shim ao pacote/nativo por metadados confiáveis do gerenciador ou por uma prova controlada do alvo real, se essa investigação for necessária;
- sem associação comprovada, responder diagnóstico de resolução ambígua/não suportada; não substituir por um nativo arbitrário da mesma versão;
- adicionar regressão com duas instalações diferentes da mesma versão e com contextos distintos.

Isso não significa aceitar falha no nvm instalado: o caminho npm/atalho textual já observado pode fornecer uma associação verificável. Significa que a regra genérica para qualquer atalho opaco ainda não está fechada. A exigência de descoberta das instalações documentadas permanece; ela não pode ser declarada satisfeita por igualdade de semver.

## 3. Qual passo gravou trust_level

### Evidência da execução anterior

**Testado na passagem anterior, registrado nesta thread.** Na prova EXEC-20261115:

- o turno supervisionado começou às 11:58:08 locais;
- a alteração do config.toml global foi observada antes de iniciar a TUI;
- o mtime observado da configuração foi 11:58:08.268, na abertura supervisionada;
- o primeiro turno do rollout começou às 11:58:10.180;
- a TUI de retomada só foi aberta por volta de 12:05, com o primeiro turno interativo às 12:06:05.984.

Portanto, **a TUI codex resume não criou aquela entrada**. Ela já existia. A evidência temporal localiza a gravação na abertura da sessão supervisionada; a implementação upstream explica o mecanismo.

Para E2E-20261115, da prova 0.167.2 anterior, não tenho uma observação equivalente de antes/depois que isole cada operação. O código dessa versão contém a mesma condição de gravação. Atribuir a primeira entrada especificamente à TUI seria incorreto; atribuir sua autoria operacional exata apenas pela existência da entrada também seria excessivo.

### Mecanismo no Codex

**Documentado no código oficial, versões fixadas 0.169.0 e 0.167.2.** O caminho thread_start_task escreve confiança quando há cwd explícito, confiança efetiva ausente, configuração com projeto e permissões efetivas que permitem escrita no cwd. Ele chama set_project_trust_level com Trusted, usando a raiz do repositório quando resolvida, ou o cwd. O setter persiste em CODEX_HOME/config.toml. Não depende de uma ferramenta do modelo nem de aceitar um diálogo na TUI.

Fontes: [thread_start_task 0.169.0, linhas 1475–1549](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server/src/request_processors/thread_processor.rs#L1475), [mesmo caminho na 0.167.2](https://github.com/openai/codex/blob/rust-v0.167.2/codex-rs/app-server/src/request_processors/thread_processor.rs), [setter de configuração](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/core/src/config/mod.rs).

**Documentado no mARC atual.** src/daemon/codex-app-server-turn.ts:254-273 envia cwd explícito e sandbox na abertura; src/daemon/codex-turn-executor.ts:89-93 já inicia o processo no workspaceRoot. A combinação atual aciona aquele caminho quando as demais condições forem atendidas. A gravação acontece no thread/start, antes de turn/start; não é consequência de message_post nem da detecção do executável.

**Documentado, mecanismo distinto.** A TUI também pode persistir confiança quando o usuário a concede por seu fluxo de confiança: write_trusted_project → config/batchWrite. Isso explica como ela pode escrever em outros casos, mas não muda a cronologia da EXEC-20261115. Fonte: [config_update.rs 0.169.0, linhas 154–178](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/tui/src/config_update.rs#L154).

### E numa workspace real?

**Documentado + inferido da ligação mARC/Codex:**

| Estado efetivo | Efeito daquele ramo do App Server |
|---|---|
| Sem decisão de confiança; cwd explícito e escrita efetiva | Pode acrescentar Trusted ao config.toml do usuário. Vale para workspace real, não só temporária. |
| Explicitamente Untrusted | O teste trust_level.is_none() é falso: aquele ramo não promove nem sobrescreve a decisão. |
| Já Trusted | Aquele ramo não precisa persistir confiança outra vez. |
| Escrita solicitada, mas permissões efetivas somente leitura | Não satisfaz a condição de escrita; não inferir confiança só pelo parâmetro solicitado. |

A distinção entre “sem decisão” e “explicitamente Untrusted” é essencial. Em Windows, a política efetiva também pode depender da preparação do sandbox; o parâmetro workspace-write, isolado, não prova qual política entrou em vigor. O rollout da prova anterior confirmou escrita efetiva.

Há testes oficiais correspondentes: thread_start_workspace_write_respects_effective_permissions_for_project_trust, thread_start_with_managed_read_only_does_not_trust_or_load_project_mcp, thread_start_with_read_only_sandbox_does_not_persist_project_trust, thread_start_preserves_untrusted_project_trust e thread_start_skips_trust_write_when_project_is_already_trusted. [Fonte dos testes 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/app-server/tests/suite/v2/thread_start.rs).

## 4. Ponto pendente: impedir essa persistência na tarefa E

**A detecção automática do nativo não corrige esse efeito.** O plano precisa incluir um contrato de abertura supervisionada que preserve a configuração e a decisão de confiança do humano.

Critérios mínimos para fechar a pendência:

1. Definir o comportamento para confiança ausente, Trusted e explicitamente Untrusted, incluindo raiz do repositório e cwd aninhado. Não promover silenciosamente confiança ausente ou explicitamente Untrusted a Trusted.
2. Evitar que a abertura supervisionada provoque aquela escrita. Não basta instruir o modelo a não alterar configuração, porque a gravação ocorre antes do turno.
3. Preservar workspace-write autorizado, aprovações, configuração efetiva e o fluxo MCP. Não resolver passando para modo permissivo, desativando controles ou restaurando o arquivo depois: restauração posterior ainda é mutação e pode sobrescrever edição concorrente.
4. Provar criação e retomada usando CODEX_HOME isolado e uma configuração canário: comparar bytes antes/depois, preservar Untrusted, conferir cwd real, sandbox, ferramentas necessárias e ausência de confiança persistida. Repetir o caminho real já corrigido somente depois dessa prova isolada. Não usar a configuração real do humano como bancada.

**Candidato à correção mínima, inferido e ainda não testado:** como o processo já inicia na workspace, avaliar omitir cwd explícito no thread/start e conferir o cwd efetivo devolvido. Isso evita uma condição do ramo identificado. Não aprovo essa omissão como solução completa sem verificar o fallback, a retomada e o carregamento de configurações/MCP: não confiar no projeto pode manter as camadas locais desabilitadas. Não se deve forçar Trusted só para voltar a carregá-las.

Se essa abordagem não preservar o contrato, o plano deve trazer outra solução sem escrita e sem promoção implícita, ou uma recusa explícita antes da abertura de escrita. Alterar CODEX_HOME indiscriminadamente também não é uma correção pronta: afeta autenticação, configuração e localização dos rollouts para codex resume.

## Fechamento do alinhamento

A revisão incorporou corretamente a decisão principal do parecer anterior: **normalizar para o nativo, preservando a identidade existente**.

Faltam exatamente:

1. substituir a associação de atalho opaco apenas por versão por uma regra de proveniência verificável, com a regressão de versões iguais;
2. especificar e testar o contrato de não persistência de confiança, antes de usar workspace real sem decisão de confiança.

Os demais itens estão alinhados, com as precisões de implementação da tabela. A investigação desta passagem não autoriza despacho nem implementação enquanto esses dois pontos estiverem abertos.
