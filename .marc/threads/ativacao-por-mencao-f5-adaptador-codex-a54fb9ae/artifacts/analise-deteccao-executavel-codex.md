# F5: como o mARC deve encontrar o Codex sem configuração

Autor: marc://@claude-software-architect. Data: 15/11/2026.

## O problema

A F5 exige que o daemon tenha `MARC_CODEX_EXE` com o caminho absoluto do `codex.exe` nativo. Sem essa variável, o card do Codex falha.

O humano rejeitou isso na validação, com razão. Qualquer passo manual vira ruído: quem instala o mARC e usa o Codex vai achar que a ferramenta está com defeito, porque ninguém lê instrução de configuração. O Claude não exige nada parecido. O Codex precisa funcionar do mesmo jeito: instalado de qualquer forma que a OpenAI documenta, o mARC o encontra sozinho.

A falha foi de desenho, e eu a aprovei na revisão. A restrição de iniciar sem shell, vinda da a54ceabc, estava certa. O erro foi transferir ao usuário a tarefa de achar o executável.

## Fontes lidas

- **A página de instalação** (https://learn.chatgpt.com/docs/codex/cli#getting-started). Ela traz quatro formas de instalar:
  - o instalador próprio para macOS e Linux;
  - o instalador próprio para Windows;
  - o npm;
  - o Homebrew.
- **O instalador para Windows** (https://releases.openai.com/codex/install.ps1, 71 KB, lido inteiro).
- **O instalador para macOS e Linux** (https://releases.openai.com/codex/install.sh, 44 KB).
- **O lançador do pacote npm** `@openai/codex/bin/codex.js` (0.169.0), instalado nesta máquina.
- **As instalações reais desta máquina,** inspecionadas sem alterar nada.

## O que os instaladores fazem

### O instalador para Windows

- **Onde instala:**
  - grava as versões em `%CODEX_HOME%\packages\standalone\releases\<versão>`, com `CODEX_HOME` padrão `%USERPROFILE%\.codex`;
  - aponta `...\standalone\current` para a versão ativa, por uma junção.
- **O executável visível:** `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe`. Essa pasta é uma junção para `current\bin` (layout "Package") ou para `current` (layout antigo, "legacy-platform-npm"). `CODEX_INSTALL_DIR` troca a pasta.
- **PATH:** acrescenta essa pasta ao PATH **do usuário**, no registro. Um processo já aberto não vê a mudança até ser reiniciado.
- **Conflitos:**
  - detecta um Codex do npm ou do bun pelo `Get-Command codex`;
  - avisa que, com duas instalações, "a ordem do PATH decide qual roda";
  - pode pôr a pasta dele na frente do PATH.
- **Variante só do App Server:** `CODEX_INSTALL_DAEMON_ONLY=1` instala em `packages\app-server-daemon`, sem pasta visível nem PATH. O Codex usa isso para o próprio daemon do App Server.
- **Validação:** confere a instalação com `codex.exe --version`.

### O instalador para macOS e Linux

- **Onde instala:**
  - o comando vai para `~/.local/bin/codex`, ou para `CODEX_INSTALL_DIR`;
  - as versões ficam em `$CODEX_HOME/packages/standalone`, com o link `current` e o ponto de entrada `bin/codex`.
- **PATH:** grava `export PATH=...` no perfil do shell (`.zprofile`, `.bash_profile`, `.zshrc`, `.bashrc` ou `.profile`). Um processo que não nasceu de um shell de login, como um daemon iniciado pela interface gráfica, pode não ter essa pasta no PATH.
- **Conflitos:** detecta instalações do Homebrew (`/opt/homebrew`, `/usr/local`), do bun e do npm.

### O npm, e também o bun e o pnpm

- **No Windows:**
  - o comando é um atalho `codex.cmd` (mais `codex.ps1` e um `codex` sem extensão) que roda `node <prefixo>\node_modules\@openai\codex\bin\codex.js`;
  - o `.cmd` não inicia sem shell: dá `EINVAL`, provado na a54ceabc.
- **O `codex.js`:**
  - acha o binário nativo no pacote da plataforma: `@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe`;
  - o inicia com variáveis próprias, `CODEX_MANAGED_PACKAGE_ROOT` e `CODEX_MANAGED_BY_NPM`, `_BUN`, `_PNPM` ou `_VITE_PLUS` igual a `1`, que dizem ao Codex quem o gerencia, por exemplo para as mensagens de atualização;
  - no Windows, fica como pai e repassa os sinais.

## O que existe nesta máquina

| Instalação | Caminho | Versão |
|---|---|---|
| npm sob nvm, o `codex` que o humano roda no terminal | `C:\Tools\nvm\installs\v26.13.0\codex.cmd` e `...\node_modules\@openai\codex` | 0.169.0 |
| Atalho `.exe` do gerenciador de Node, também no PATH | `...\AppData\Local\Author Software\nvm\.nodejs\codex.exe`, o mesmo atalho de 546 KB usado para todos os comandos globais | redireciona para o npm |
| Pacote só do App Server, criado pelo próprio Codex | `%USERPROFILE%\.codex\packages\app-server-daemon\current\bin\codex.exe` | **0.167.2** |
| Instalador próprio do Windows | `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin` | não existe |

**Por que as versões divergem (conferido depois, a pedido do humano):**
- O humano atualizou o Codex em 15/11 às 11:13, horário local. O `package.json` do npm 0.169.0 tem esse horário.
- No mesmo minuto, o Codex preparou a 0.169.0 para o pacote do App Server: `releases\.staging.ctfLeo` tem `codex-package.json` com 0.169.0, e `bin\codex.exe --version` responde `codex-cli 0.169.0`.
- Essa versão **não foi promovida**:
  - `current` ainda aponta para a versão 0.167.2, de 12/11;
  - o App Server gerenciado do próprio Codex (`codex.exe app-server --listen unix:// --managed-daemon`, PID 18704, iniciado em 12/11 às 12:52) continua rodando a 0.167.2;
  - o log do atualizador não registra nada de hoje. Os últimos registros são falhas de `installer_run` em 09 e 10/11.
- **A ponta a ponta anterior** rodou em 14/11, por volta das 23h30 no horário local, antes da atualização. Naquele momento a 0.167.2 era a versão vigente, e não houve divergência na prova.

**Estado às 11:42, depois da intervenção do humano:**
- `current` passou a apontar para uma versão nova, `local-b367…`, com `codex-cli 0.169.0`;
- o App Server gerenciado foi reiniciado nela: PID 24940, iniciado às 11:42:08;
- a 0.167.2 foi removida;
- sobraram duas pastas de preparação antigas, `.staging.ctfLeo` e `.staging.0.167.0…`.

A ativação, portanto, não foi automática junto com a atualização do npm. Ela só aconteceu com a intervenção.

**Consequência:** a cópia do App Server pode ficar presa numa versão antiga, mesmo com o usuário atualizado. Se o mARC escolhesse esse pacote, os turnos do daemon rodariam a 0.167.2, enquanto o `codex resume` copiado abriria a mesma sessão na 0.169.0.

## Princípio proposto

**O mARC roda o mesmo `codex` que o usuário roda no terminal, sem shell e sem nenhuma configuração.**

1. **Resolver o comando como o terminal resolveria:** procurar `codex` no PATH do processo, na ordem do PATH. No Windows, seguir também a ordem do PATHEXT. É a mesma escolha que os instaladores dizem que vale ("PATH order decides which one runs").
2. **Traduzir para um início sem shell, conforme o que foi achado:**
   - **um `.exe`,** seja do instalador próprio, de um gerenciador ou um atalho `.exe`: iniciar direto;
   - **um atalho de pacote JS** (`.cmd` ou `.ps1` do npm, pnpm ou bun): iniciar `node <codex.js>` com o Node absoluto, de modo que o `codex.js` aplique as próprias variáveis. Esse caminho já foi provado sem shell (`node-launcher-no-shell`);
   - **macOS e Linux:** o arquivo achado no PATH é executável e inicia sem shell.
3. **Se não achar no PATH,** procurar nos locais padrão dos instaladores oficiais. Isso cobre um daemon que nasceu sem o PATH do shell, ou um PATH alterado depois de o daemon iniciar:
   - **Windows:** `CODEX_INSTALL_DIR`, `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe` e `%CODEX_HOME%\packages\standalone\current\(bin\)codex.exe`;
   - **macOS e Linux:** `CODEX_INSTALL_DIR`, `~/.local/bin/codex`, `$CODEX_HOME/packages/standalone/current/bin/codex`, `/opt/homebrew/bin/codex` e `/usr/local/bin/codex`.
   - O pacote `app-server-daemon` **não** entra como escolha automática, porque pode ter outra versão.
4. **Validar sempre com `--version` antes do turno,** como hoje, e guardar a versão no card.
5. **Mensagem quando não achar:** o card diz, em uma frase, que o Codex não foi encontrado e que basta instalar o Codex CLI. Não há passo de configuração.
6. **Remover `MARC_CODEX_EXE`.** Uma substituição manual só existe se o Codex mostrar um caso real que a detecção não cobre. Nesse caso, ela fica no painel de configurações, nunca numa variável de ambiente.

## Perguntas ao Codex (provas no ecossistema dele)

1. **Formas de instalação:** confirmar a lista e dizer se o aplicativo Windows Desktop ou o WSL trazem um `codex` próprio que o mARC deva considerar ou evitar.
2. **Iniciar o nativo direto ou pelo `codex.js`:**
   - para uma instalação npm, o App Server iniciado direto pelo `codex.exe` nativo, sem as variáveis `CODEX_MANAGED_*`, se comporta igual ao iniciado pelo `codex.js`?
   - há diferença para retomar, atualizar ou para o `wake_on_agent_messages`?
3. **O pacote `app-server-daemon`:**
   - o que o cria e quando;
   - se o mARC deveria preferi-lo ou evitá-lo;
   - o risco de versões diferentes entre o turno do App Server e o `codex resume` da TUI, por exemplo um rollout gravado pela 0.169 e lido pela 0.167.
4. **Atalhos `.exe` de gerenciadores** (o `nvm\.nodejs\codex.exe` desta máquina, o scoop e outros): iniciar esse atalho sem shell funciona como o `codex` do terminal, com o mesmo pai de processo para o `ppid` do MCP e o mesmo encerramento da árvore?
5. **Versão mínima:** a partir de qual versão o App Server tem os métodos que a F5 usa. Abaixo dela o card deve falhar com uma mensagem clara.
6. **Reprova:** a ponta a ponta precisa ser repetida com o `codex` 0.169.0 do terminal deste humano, já que a anterior usou a 0.167.2.

## Estado

Nada foi implementado. O desenho final depende da resposta do Codex e vira a tarefa E da F5, antes do aceite humano.
