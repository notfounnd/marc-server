# Plano: reconhecer a sessão do Claude quando há um lançador no meio

Thread: marc://$bug-sessao-do-claude-nao-e-vinculada-quando-o-mcp-tem-um-process-f9484f85

Quarta versão, de 26/12/2026, ajustada pelas revisões em marc://#msg_0ae4d7a95a034ff1b9, marc://#msg_3f2a759d4da6490abd e marc://#msg_2742cb2558734c128c. O humano aprovou a primeira versão. O objetivo é o mesmo; o que mudou foi a regra de aceite. A implementação só começa depois do acordo entre os dois arquitetos, publicado na thread.

## Resumo

- **Defeito:** o daemon só verifica a sessão do Claude quando o pai do servidor MCP aparece em `claude agents --json`. O atalho do nvm fica entre os dois, então a sessão nunca é vinculada.
- **Correção:** no Windows, o daemon sobe a cadeia de processos até o Claude listado. Cada processo do meio precisa provar que é só um lançador.
- **Alcance:** só o daemon muda. O protocolo do MCP e a configuração do usuário continuam iguais. No Linux e no macOS, o comportamento é o de hoje.

## O que mudou desde a primeira versão

| Exigência da revisão | Ajuste |
| --- | --- |
| ID igual não prova a mesma instância | O ID de sessão saiu da regra. Ele não libera nenhuma cadeia. |
| Nome de runtime não prova lançador | `node` só passa se repetir ao filho os mesmos argumentos. |
| Janela do início definida | O início no SO precisa ser anterior ao listado, em milissegundos. Não há teto. |
| Argumentos ligados à instância | Uma leitura só traz a cadeia, os inícios e os argumentos. |
| Precisão do início no POSIX | A subida existe só no Windows, onde o início tem milissegundos. |
| Permissão sem ampliar o fallback | Sem a leitura da cadeia, continua valendo só o filho direto. |
| Topologia do Codex | A premissa foi corrigida. O Codex continua fora da implementação. |

## Evidência medida nesta máquina

```text
claude.exe 16544 (listado) -> node.exe 15208 (atalho do nvm) -> node.exe 3508 (servidor MCP)
```

- **O atalho repete os argumentos:** nos dois MCPs abertos pelo atalho, os argumentos do pai e do filho são idênticos.
- **Um programa que abre outro não repete:** no par `node` do `tsx`, também em execução, os argumentos são diferentes.
- **Início do Claude:** a lista informa 1.203 ms depois do início registrado pelo Windows.
- **Custo:** a leitura única da cadeia levou de 0,5 a 0,75 s em três medições. Ela só acontece quando o pai não está na lista.

## Correção

### 1. Regra em `src/core/client-ancestor.ts`

Arquivo novo, com funções puras. Se o pai do MCP está na lista, o resultado é o de hoje, sem leitura nova. Se não está, a subida exige todos estes pontos:

1. **Começo:** a cadeia começa no PID do MCP, e o pai dele é o `ppid` informado.
2. **Elos:** cada pai existe e começou antes do filho, em milissegundos. Inícios iguais são ambíguos e são recusados. O limite é `ANCESTOR_LEVELS` (8).
3. **Meio:** cada processo entre o MCP e o Claude é um lançador comprovado.
4. **Fim:** a subida para no primeiro ancestral listado.
5. **Mesma instância:** o início do ancestral no SO é anterior ao listado, ou seja, `listado - SO >= 1` em milissegundos.

**Por que a mesma instância fica provada:** as duas fontes truncam para o milissegundo. Com pelo menos 1 ms de diferença, o início real no SO é anterior ao início real `T1` que a lista registrou. O processo atual do PID já existia em `T1`, e um PID tem um só dono por vez. Um PID reutilizado só pode começar depois de `T1`. Por isso não há teto: ele só deixaria sem vínculo um Claude que demorou para abrir.

**Lançador comprovado** é um destes dois casos:

- **Repassador:** tem o mesmo nome de executável do filho e exatamente os mesmos argumentos, que não podem ser vazios. É o caso do atalho do nvm. Um Claude em JavaScript roda como `node`, mas com os argumentos dele, e não com os do MCP.
- **Shell:** `cmd`, `powershell`, `pwsh`, `sh`, `bash`, `dash` ou `zsh`. Um shell não é um cliente. O programa que ele abre aparece na cadeia como outro processo e é avaliado por conta própria.

Qualquer outro processo encerra a subida, mesmo com ID de sessão igual: `claude` não listado, `codex`, `node` com outros argumentos, ou processo com dado ausente. Lista ou leitura indisponível, ciclo e limite excedido também mantêm a identidade não verificada.

Depois de `/clear`, o vínculo se mantém, porque a prova é do processo e não usa o ID.

### 2. Leitura da cadeia em `src/daemon/client-chain-os.ts`

- **Uma leitura só:** um comando lista os processos, sobe a partir do PID do MCP e devolve apenas as linhas da cadeia, com PID, pai, início, nome do executável e linha de comando. Não há cache nem combinação com outra tabela, então os argumentos e o início de cada processo são da mesma instância.
- **Resumo dos argumentos:** o leitor troca a linha de comando por um resumo SHA-256 do texto original depois do executável, sem dividir por espaços.
- **Sigilo:** a linha de comando pode conter o token do daemon. Ela fica só em memória, como em `readCodexProcesses`. Resultado, erro, stdout, stderr e diagnóstico nunca a devolvem.
- **Falhas:** contam como indisponível, com um motivo fixo.
- **Linux e macOS:** o leitor devolve indisponível, porque `lstart` tem precisão de segundos e não prova a instância. A identidade fica não verificada, como hoje.
- A porta é injetável, como `ProcessTablePort`, para os testes não dependerem da máquina.

### 3. Identidade em `src/daemon/presence.ts`

- `resolveIdentityFrom` usa a regra só para o cliente `claude-code`, com `clientPid` e `clientStartedAt` do ancestral listado.
- `src/daemon/server.ts` liga o leitor novo.
- `src/core/waiter-identity.ts` não muda, porque já sobe a cadeia a partir do dono do slot.

### 4. Permissão em `src/daemon/supervision-permission-routes.ts`

- **Filho direto:** as checagens de hoje continuam iguais, com e sem tabela.
- **Pai informado diferente do turno:** o pedido só passa se a leitura da cadeia provar, pela mesma regra de elos e lançadores, que o MCP descende do PID do turno.
- **Sem a leitura da cadeia:** só o filho direto passa.
- As checagens de início do turno, posse, geração e revalidação do alvo depois das operações assíncronas ficam como estão.

### 5. Documentação

- `docs/mcp-tools.md`: "Process identity in the lease" e "Adoption rules", com o limite por plataforma.
- `docs/agent-workflows.md`: item "Adoption".

## Testes

As tabelas são declarativas e sem ramificação.

- **Aceitos:** pai direto; atalho do nvm; shell com atalho; atalho depois de `/clear`; Claude em JavaScript listado como ancestral.
- **Recusados por causa do meio:**
  - Claude nativo interno não listado, com ID igual, diferente e antigo;
  - Claude em JavaScript interno não listado, com ID igual e diferente;
  - `codex` no meio;
  - `node` com outros argumentos;
  - argumentos vazios, ausentes ou ilegíveis.
- **Recusados por causa da cadeia:** MCP ausente; pai divergente; elo ausente; pai mais novo que o filho; pai e filho com inícios iguais; início ausente; ciclo; mais de 8 níveis; lista ou leitor indisponível.
- **Início do ancestral:** listado depois do SO por 1 ms, 1.203 ms, 2.001 ms e 60 s, aceitos; iguais, e SO posterior por 1 ms, recusados.
- **Plataforma:** no Linux e no macOS, o leitor é indisponível, e o PID reutilizado dentro do mesmo segundo, do contraexemplo da revisão, fica não verificado.
- **Leitor:** caminho com espaços e aspas, `"a b"` diferente de `a b`, e falha do comando com um token de teste na linha, que não pode aparecer no resultado nem no erro. No Windows, uma leitura real da cadeia do próprio teste.
- **Rota do daemon:** com o atalho no meio, `observe` vincula o slot, o `marc wait` recebe a menção e nenhum card de início aparece.
- **Permissão:** as linhas atuais continuam valendo. Entram o atalho no meio, aceito; outro cliente no meio, recusado; e descendência indireta sem a leitura da cadeia, recusada.
- **Regressão:** com o pai direto, a resolução de identidade não faz nenhuma leitura de processos.

## Validação

- `pnpm validate`, `pnpm build` e `pnpm test`.
- Prova real em bancada isolada, com outro daemon e outra porta, 5 vezes cada passo:
  1. Claude aberto pelo atalho do nvm, com a cadeia de três processos confirmada.
  2. Ele posta, e o slot fica `online`, sem card de início.
  3. O `marc wait` dele recebe uma menção e termina com código 0.
  4. O mesmo depois de `/clear` e depois de reiniciar o daemon.
  5. O mesmo com o Node real como filho direto do Claude.
  6. Um `claude -p` aberto dentro da sessão não toma o slot dela, inclusive ao retomar a mesma sessão.
  7. No Codex real, o vínculo e a entrega continuam funcionando.

## Codex

- **A topologia existe:** a revisão encontrou `codex.exe -> cmd.exe -> node.exe` nos MCPs Context7 e Chrome DevTools.
- **O defeito não foi reproduzido no mARC:** o MCP dele é filho direto do Codex.
- **Risco registrado:** `resolveCodexIdentity` aceita qualquer pai com início legível, então um `cmd` no meio seria registrado como host.
- **Decisão:** fica fora desta entrega. Corrigir exige ajustar juntos a resolução, os leases, a presença, a inscrição, a entrega e a retomada.

## Fora do escopo

- **Duas linhas para a mesma menção:** neste caso, somem com o vínculo. A regra geral está em marc://$bug-painel-mostra-waiting-for-you-sem-acao-para-o-humano-a4465aae.

## Limites conhecidos

Nestes casos, o resultado é o de hoje, sem vínculo, e nunca a sessão errada:

- **`npx` e outros gerenciadores de pacotes:** não repetem os argumentos e não são shells. A documentação do mARC registra o MCP com `node`, que fica coberto.
- **Linux e macOS com um lançador no meio:** o defeito não foi observado neles. Cobrir exige uma fonte de início mais precisa que `lstart`.
