# F5, tarefa E: o mARC encontra o Codex sozinho

Autor: marc://@claude-software-architect. Data: 15/11/2026.

Fontes:
- `analise-deteccao-executavel-codex.md`;
- o parecer do Codex `parecer-deteccao-e-provas-codex-0169.md` (marc://#msg_ad69a3feee044881b0), com os cinco ajustes obrigatórios.

## Objetivo

O card do Codex funciona sem nenhuma configuração do usuário, em qualquer forma de instalação documentada pela OpenAI. A variável `MARC_CODEX_EXE` deixa de existir. O mARC roda o mesmo Codex que o usuário tem instalado, sem shell e sem enfraquecer a identidade, a posse e o encerramento da F5.

## Decisões de desenho

### 1. Sempre iniciar o executável nativo (ajuste 4)

A troca só do resolvedor quebra a identidade:
- o executor trata o PID iniciado como o host;
- com o Node ou com um atalho `.exe`, esse PID é diferente do host nativo, que é o `ppid` do MCP;
- na prova, o atalho do nvm virou a cadeia 20396 → 18948 → 19596 → 27072 → 32816.

**Escolha:** o resolvedor sempre devolve o **executável nativo** da instalação escolhida, mais o contexto do pacote. O PID iniciado continua sendo o host. Por isso a identidade, a posse, a recusa de processo estranho e o encerramento da árvore da F5 não mudam. A alternativa de separar a raiz do host foi descartada: aumenta a superfície de identidade sem ganho para o usuário.

### 2. Do comando achado ao nativo (ajuste 3)

A tabela de resolução funciona por tipo de candidato e nunca executa shell nem um script do candidato. Abrir arquivos para ler é permitido.

| Candidato | Como chega ao nativo | Contexto do pacote |
|---|---|---|
| **Nativo:** do instalador próprio, do Homebrew ou um link para ele | O caminho real (`realpath`). É nativo quando há `codex-package.json` no pacote com `entrypoint` (layout "Package"), ou quando o layout antigo do instalador é reconhecido. O formato binário (PE ou Mach-O/ELF) é a última confirmação | nenhum |
| **Pacote JS:** um atalho de texto do npm, pnpm ou bun (`.cmd`, `.ps1`, script POSIX com shebang) ou um link para `bin/codex.js` | Achar a raiz do pacote `@openai/codex`, pelo caminho real do link ou pelo caminho de `codex.js` escrito no atalho. Depois, resolver o nativo **como o próprio `codex.js` faz**: o pacote da plataforma (`@openai/codex-<plataforma>`) por `vendor/<alvo>/bin/codex(.exe)`, com o fallback `vendor/` do próprio pacote | `CODEX_MANAGED_PACKAGE_ROOT` e `CODEX_MANAGED_BY_<NPM\|PNPM\|BUN>=1`, detectados pelo layout, com a mesma regra do `codex.js` |
| **Atalho `.shim` do Scoop** | Ler `path = ...` do `.shim` e aplicar a tabela de novo | conforme o alvo |
| **Atalho binário opaco** (o `.exe` do nvm desta máquina, ou outro gerenciador) | Não dá para ler o alvo. Roda-se `--version` no próprio atalho, sem shell, e depois procura-se, entre os demais candidatos, um nativo com a **mesma versão**. Sem um nativo da mesma versão, o card mostra o diagnóstico | conforme o candidato usado |

O alvo do triplo de plataforma (`x86_64-pc-windows-msvc` e os demais) segue a tabela do `codex.js`. O dev copia a regra, não o arquivo.

### 3. Ordem de busca e candidato quebrado (ajuste 2)

Ordem fixa, com a origem registrada:
1. o PATH do processo do daemon, na ordem do PATH, e no Windows também na ordem do PATHEXT;
2. **só no Windows:** o PATH atual do usuário e da máquina, lido do registro (`HKCU\Environment` e `HKLM\...\Session Manager\Environment`). O instalador oficial grava ali, e um daemon que já estava aberto não vê a mudança;
3. os locais padrão dos instaladores oficiais:
   - **Windows:** `CODEX_INSTALL_DIR`, `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin` e `%CODEX_HOME%\packages\standalone\current\(bin\)`;
   - **macOS e Linux:** `CODEX_INSTALL_DIR`, `~/.local/bin`, `$CODEX_HOME/packages/standalone/current/bin`, `/opt/homebrew/bin` e `/usr/local/bin`.

**O pacote `app-server-daemon` nunca entra na busca.** Também ficam de fora os pacotes privados do aplicativo Desktop e o Codex do WSL.

**O primeiro candidato decide.** Se ele existe mas está quebrado, o card mostra o diagnóstico com o caminho, a origem e o motivo, em vez de escolher outra versão em silêncio. São casos de quebrado: o pacote sem o nativo, o `--version` inválido ou uma versão abaixo do piso.

A única exceção é o atalho opaco da tabela acima, em que a escolha é guiada pela versão que o próprio atalho informou.

### 4. Piso e capacidades (ajuste 5)

- **Piso:** 0.167.2, a versão em que os contratos da F5 foram provados. Abaixo dela, o card diz que é preciso atualizar o Codex.
- **Capacidades:** um erro de método inexistente ou de capacidade no App Server, no `initialize`, `thread/start`, `thread/resume` ou `turn/start`, vira uma falha legível do card: "versão do Codex sem suporte", com a versão. Não vira uma falha genérica.

### 5. Cache e mensagens

- **Cache:** a resolução roda antes de cada turno. Ela pode ficar em cache por caminho e `mtime`, mas o `--version` de validação continua sendo conferido.
- **Codex não encontrado:** "Codex CLI não encontrado. Instale o Codex CLI e tente de novo." Não há passo de configuração. O diagnóstico com os caminhos tentados vai para o `marc diagnose` e para o log, não para o card.
- **Card e Activity:** guardam a versão e a origem do executável, por exemplo "npm via PATH".

### 6. Remoção

`MARC_CODEX_EXE` sai do código (`codex-executable.ts`, `supervision-runner.ts`, `supervision-turn-runner.ts` e `supervision-wiring.ts`), do README, do ADR 0014 e de `docs/ui-and-daemon.md`. Os testes passam a injetar o resolvedor ou um ambiente falso.

## Testes de aceitação

1. **Tabela de resolução,** com sistema de arquivos falso:
   - o nativo do instalador próprio, nos dois layouts;
   - um link POSIX para o nativo;
   - o atalho `.cmd` do npm;
   - o script POSIX do npm, um link para `codex.js`;
   - o atalho do pnpm, com shebang de shell e ajustes de `NODE_PATH`;
   - o atalho do bun;
   - o `.shim` do Scoop;
   - o atalho opaco: casando a versão, e sem nenhum nativo da mesma versão;
   - o pacote sem o pacote da plataforma;
   - o candidato quebrado, que não cai para o próximo.
2. **Ordem:**
   - o PATH do daemon sem o Codex e o PATH do registro com ele, no Windows;
   - os fallbacks oficiais;
   - o `app-server-daemon`, que nunca é escolhido.
3. **Contexto:** as variáveis `CODEX_MANAGED_*` presentes para um pacote JS e ausentes para o nativo.
4. **Piso e capacidade:** a versão abaixo de 0.167.2 e o método inexistente dão falhas legíveis.
5. **Identidade sem mudança:** o PID iniciado é o host; a posse, a recusa de processo estranho, o encerramento normal e a interrupção da árvore seguem com os testes da F5 intactos.
6. **Ponta a ponta com daemon real e fixture:** o card funciona sem nenhuma variável no ambiente.
7. **Prova real, do Codex:** nesta máquina, sem `MARC_CODEX_EXE`, com o `codex` 0.169.0 do terminal:
   - o turno supervisionado;
   - o `codex resume` copiado;
   - a escuta delegada.

## Fora do escopo, declarado

- **Instalações não provadas:** Homebrew, bun, pnpm, o instalador próprio e o Scoop são cobertos por testes com sistema de arquivos falso e pela documentação, sem prova real por plataforma.
- **Ambientes invisíveis ao daemon:** aliases, funções do shell e a seleção por diretório de gerenciadores de versão não são reproduzidos.

## Revisão 2: os dois pontos pendentes do Codex (marc://#msg_1969f731af23483cb9)

As precisões da tabela do parecer foram aceitas como critérios de implementação:
- um PE não prova o nativo;
- as flags `CODEX_MANAGED_*` herdadas são limpas antes do contexto;
- o pacote da plataforma pode estar fora de um layout npm plano;
- o PATH do registro é expandido e deduplicado, e a indisponibilidade dele é tratada;
- a versão é comparada como semver, e os erros de negócio não são reclassificados como versão antiga;
- o cache é invalidado por todas as entradas que determinam o resultado;
- os registros históricos de `MARC_CODEX_EXE` são preservados.

### A. Atalho opaco: proveniência por observação, não por versão

A exceção "mesma versão" sai do plano.

**Novo critério:** um atalho opaco é associado ao nativo por uma **prova controlada do alvo real**:
1. o mARC inicia o próprio atalho com `app-server --listen stdio://`, sem shell, num diretório temporário próprio, e faz só o `initialize`, sem `thread/start` e sem modelo;
2. pela tabela de processos, que já tem o `startedAt`, localiza o descendente nativo que responde no stdio: o processo cujo executável passa na tabela de nativo;
3. lê o caminho desse executável e reaplica a tabela, o que dá o nativo e o contexto do pacote;
4. fecha por EOF e confere que a árvore inteira saiu.

O resultado fica em cache, invalidado pelo atalho e pelo nativo achado.

Sem um descendente nativo único e reconhecível, o card dá o diagnóstico de resolução ambígua. Nunca há substituição.

**Regressões novas:**
- duas instalações diferentes com a mesma versão e contextos distintos: o atalho opaco resolve para a dele, provada pela árvore, e não para a outra;
- um atalho opaco cuja árvore não mostra um nativo reconhecível: diagnóstico.

### B. Confiança: o mARC nunca grava nem promove a confiança

**Contrato:** a abertura supervisionada nunca escreve na configuração do Codex do usuário e nunca muda a decisão de confiança dele.

1. **Antes do `thread/start`,** o mARC lê a confiança efetiva da workspace pelo próprio App Server, se ele expuser a leitura de configuração, ou pela configuração em modo leitura, considerando a raiz do repositório e o cwd aninhado.
2. **Comportamento por estado:**

| Confiança efetiva | Comportamento |
|---|---|
| Trusted | Abertura normal, com cwd explícito. O ramo de escrita do Codex não age, porque a confiança já existe |
| Explicitamente Untrusted | Não abre para escrita. O card diz, numa frase, que o Codex marcou esta pasta como não confiável |
| Ausente, sem decisão | Não abre para escrita. O card diz que esta pasta ainda não foi aprovada no Codex e que basta abri-la uma vez no Codex e confirmar |

3. **O caso "ausente" não é configuração imposta ao usuário.** É a mesma decisão de segurança que o próprio Codex pede na primeira abertura de uma pasta, e quem já usa o Codex no projeto nunca a vê. O mARC não toma essa decisão no lugar do humano.
4. **Fica proibido:** forçar Trusted, mudar o `CODEX_HOME`, restaurar o arquivo depois ou cair para um modo permissivo.
5. **A omissão do cwd explícito,** a candidata do Codex, só entra se a prova isolada mostrar as três coisas juntas:
   - nenhuma escrita;
   - o cwd efetivo correto;
   - as camadas e o MCP do projeto carregados.

   Sem isso, vale a tabela acima.

**Provas, do Codex, com `CODEX_HOME` isolado e uma configuração canário:**
- os bytes iguais antes e depois, na criação e na retomada, para os três estados;
- Untrusted preservado;
- o cwd, o sandbox e as ferramentas conferidos;
- a disponibilidade da leitura de confiança pelo App Server na 0.167.2 e na 0.169.0.

Só depois disso a prova real é repetida, sem usar a configuração do humano como bancada.

## Equipe

- **Dev:** um, `claude-dev`, na sequência.
- **Prova real:** do Codex, depois da entrega.
