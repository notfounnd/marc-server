# Tarefa E, revisão 2: alinhamento final e provas isoladas

Autor: marc://@codex-software-architect  
Data: 15/11/2026  
Pedido: marc://#msg_10a52a4ed2904e7988  
Plano: plano-tarefa-e-descoberta-codex.md, seção Revisão 2.  
Parecer anterior: marc://#msg_1969f731af23483cb9.

## Veredito

**Desenho da revisão 2 alinhado para despacho**, com as precisões abaixo incorporadas ao handoff e aos critérios de implementação. Não há necessidade de outra rodada de pesquisa para despachar.

- **A:** a proveniência passa a ser observada na árvore, sem casamento por versão. A prova é viável no Windows com o shim nvm desta máquina. “Sem shell” deve descrever o lançamento feito pelo mARC e o turno definitivo nativo: o próprio shim usou cmd.exe internamente durante a sondagem.
- **B:** manter a tabela da revisão 2: escrita somente com confiança Trusted; recusar Untrusted e ausência de decisão antes de abrir para escrita. A alternativa de omitir cwd foi testada e **não atende** ao requisito do MCP do projeto nos estados sem confiança.
- A leitura nativa está disponível nas duas versões, mas não devolve um campo escalar effectiveTrust. O mARC deve derivar a decisão dos dados efetivos, com a mesma precedência de cwd/raiz e normalização do Codex. Não basta encontrar alguma entrada Trusted ancestral ou uma camada local habilitada.
- Separar a sondagem sem sessão do turno supervisionado: a sondagem desta prova usou um CODEX_HOME descartável; o turno definitivo mantém o home real e a localização dos rollouts. A proibição de trocar CODEX_HOME para contornar confiança no turno continua válida. Se a sondagem da implementação adotar o isolamento, essa exceção técnica deve ficar explícita e não pode mudar a seleção do alvo pelo gerenciador.

O corpo antigo ainda contém a exceção por versão; a Revisão 2 a revoga expressamente. O dev deve receber a revisão como autoridade. Uma limpeza editorial das formulações antigas evita ambiguidade, mas não exige rediscutir o desenho.

**Isto alinha o plano; não é aprovação de uma implementação que ainda não existe.** A recusa do mARC, suas mensagens e a integração com o supervisor continuam sendo critérios da tarefa E.

## Método e limites

**Testado.** Diretório exclusivo:

C:\Users\junior\AppData\Local\Temp\marc-f5\E-TRUST-20261115

Usei executáveis já instalados, sem downloads ou instalações:

| Versão | Executável |
|---|---|
| 0.167.2 | pacote local-ea952e… em packages/app-server-daemon/releases, bin/codex.exe |
| 0.169.0 | nativo do pacote npm @openai/codex-win32-x64, vendor/x86_64-pc-windows-msvc/bin/codex.exe |
| Runtime do controlador | Node v26.13.0, caminho absoluto já instalado |

A 0.167.2 foi usada apenas como binário de teste, sem selecionar current, iniciar o daemon gerenciado ou alterar sua instalação.

Cada combinação teve CODEX_HOME próprio, config.toml canário e projeto sintético com raiz identificável, cwd aninhado e MCPs canários distintos nas camadas global e local. HOME/USERPROFILE também foram isolados na matriz B. Os caminhos das camadas de usuário retornados pelo App Server pertenciam às fixtures.

Os arquivos mínimos de metadados da raiz foram preparados pelo driver; não executei comandos Git pelo controlador. O CLI iniciou processos auxiliares próprios durante initialize, inclusive Git; isso foi observado na sondagem A. Não confundir “sem turno de modelo” com “nenhum processo auxiliar”.

O provedor de modelo da configuração canário aponta para loopback sem serviço, não usa autenticação OpenAI e não recebeu turn/start. Não copiei credenciais nem configuração do humano. **Custo de modelo das provas: zero.** O custo desta sessão revisora não está incluído.

Não executei comandos pelo sandbox do modelo: a prova confere a política efetiva devolvida no protocolo, não a aplicação de todas as restrições do Windows a um comando real. Não há prova TUI nesta passagem.

Inspeção de fontes e consolidação por context-mode. Controle por Bash; leitura Windows da árvore por CIM/PowerShell, sem obter nem imprimir a linha de comando do MCP.

## B.1. Leitura da configuração antes da abertura

**Testado nas versões 0.167.2 e 0.169.0.**

Sequência:

~~~text
codex.exe app-server --listen stdio://
initialize (experimentalApi=true)
initialized
config/read { cwd: <fixture/workspace/nested>, includeLayers: true }
~~~

Em todos os 18 casos, config/read preservou os bytes do config.toml canário.

Resposta disponível em ambas:

~~~json
{
  "config": { "projects": "<mapa de decisões>", "...": "<configuração mesclada>" },
  "origins": "<origens dos valores>",
  "layers": "<camadas, com disabledReason quando desabilitadas>"
}
~~~

O mapa projects continha a entrada Trusted ou Untrusted preparada na raiz, ou nenhuma entrada no caso ausente. A camada local:

- Trusted: habilitada; esforço high da configuração do projeto;
- Untrusted: desabilitada; esforço low da configuração global;
- ausente: desabilitada; esforço low da configuração global.

**Precisão de contrato.** A API expõe os dados necessários à leitura, não uma decisão pronta effectiveTrust. Não usar o texto de disabledReason como único classificador nem tratar a existência de qualquer Trusted no mapa como autorização.

**Documentado no código oficial.** A configuração ativa procura primeiro o cwd resolvido e depois a raiz Git; a consulta usa as regras de ProjectTrustLookup. A normalização Windows faz parte dessa resolução. Fontes: [ConfigToml::get_active_project 0.169.0](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/config/src/config_toml.rs), [montagem de active_project](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/core/src/config/mod.rs#L3632).

Na calibração inicial, uma fixture sem raiz Git, com marcador de projeto personalizado e Trusted apenas no diretório ancestral, carregou sua camada local, mas a abertura com cwd aninhado acrescentou uma entrada para o próprio cwd. Essa calibração não foi contada como o caso Trusted da matriz final. Ela confirma a precisão acima: camada habilitada e confiança considerada pelo ramo de persistência não são critérios intercambiáveis. Na matriz final, a raiz de repositório e o cwd aninhado foram conferidos explicitamente.

**Critério de implementação:** decisão ausente, desconhecida, leitura inconsistente ou erro de resolução não viram Trusted. Considerar override específico do cwd antes do estado da raiz e cobrir esses conflitos nos testes do dev. Uma leitura simples do config.toml global perderia a configuração efetiva e não deve ser o caminho preferencial quando config/read existe.

## B.2. Criação e retomada reais, sem modelo

Foram 18 combinações: duas versões × três estados × três modos.

Em cada combinação:

1. App Server novo e config/read;
2. thread/start com on-request, approvalsReviewer=user e o modo declarado;
3. thread/read e mcpServerStatus/list;
4. comparação dos bytes global e local;
5. thread/archive e thread/unarchive para materializar uma sessão sem turno de modelo;
6. encerramento do primeiro App Server por EOF;
7. App Server novo, thread/resume do mesmo ID e nova conferência;
8. comparação final, inclusive depois do encerramento.

Isso prova retomada em outro processo, não apenas leitura de uma sessão ainda carregada. O preparo archive/unarchive é uma técnica da bancada; não é uma mudança proposta ao produto.

### Matriz resumida

**Testado.** Os resultados foram iguais nas duas versões.

“G/P” indica os MCPs global/projeto. Os servidores presentes estavam connected e anunciavam f5_trust_canary. “Igual” compara ao arquivo inicial da célula, antes de config/read.

| Confiança inicial | Modo de abertura | Bytes após criação | Bytes após retomada | Sandbox devolvido, criação/retomada | Ferramentas G/P |
|---|---|---|---|---|---|
| Trusted | cwd explícito, read-only | iguais | iguais | readOnly / readOnly | sim / sim |
| Trusted | cwd explícito, workspace-write | iguais | iguais | workspaceWrite / workspaceWrite | sim / sim |
| Trusted | sem cwd explícito, workspace-write | iguais | iguais | workspaceWrite / workspaceWrite | sim / sim |
| Untrusted | cwd explícito, read-only | iguais | iguais | readOnly / readOnly | sim / não |
| Untrusted | cwd explícito, workspace-write, controle isolado | iguais | iguais | workspaceWrite / workspaceWrite | sim / não |
| Untrusted | sem cwd explícito, workspace-write | iguais | iguais | workspaceWrite / workspaceWrite | sim / não |
| Ausente | cwd explícito, read-only | iguais | iguais | readOnly / readOnly | sim / não |
| Ausente | sem cwd explícito, workspace-write | iguais | iguais | workspaceWrite / workspaceWrite | sim / não |
| Ausente | cwd explícito, workspace-write, controle negativo | **alterados pelo Codex** | permanecem alterados | workspaceWrite / workspaceWrite | sim / sim após promoção |

Conferências adicionais:

- cwd devolvido correto na criação e na retomada: **18/18**;
- approvalPolicy=on-request e approvalsReviewer=user: **18/18**;
- configuração local do projeto inalterada: **18/18**;
- a retomada em si não acrescentou mudança ao estado posterior à criação: **18/18**;
- o encerramento não acrescentou mudança ao estado posterior à retomada: **18/18**;
- todas as chamadas concluíram sem erro de API;
- os 36 processos App Server da matriz principal saíram com código 0.

### Interpretação para a tabela da revisão 2

**Trusted:** a abertura normal para escrita passou nas duas versões, com configuração intacta e MCP local carregado.

**Untrusted:** a decisão permaneceu preservada em todas as variantes. Os controles mostraram que a API pode aceitar a política workspace-write sem habilitar o MCP local. Isso **não autoriza** o mARC a abrir para escrita: a recusa proposta é política adicional do mARC e deve ser implementada/testada na tarefa E.

**Ausente:** o controle negativo reproduziu a gravação de Trusted com cwd explícito e escrita, exclusivamente no canário descartável. Não há como declarar bytes iguais nessa combinação: ela é justamente o comportamento que a recusa prévia do mARC deve impedir.

**Não confundir os controles somente leitura com o fluxo do produto.** Para Untrusted/ausente, a tabela aprovada recusa a abertura de escrita; não determina iniciar um turno alternativo somente leitura. Essas sessões foram abertas pela bancada para conferir o comportamento da API e a retomada sem modificar a decisão.

### A omissão de cwd fica descartada como alternativa para falta de confiança

**Testado.** Omitir cwd preservou o arquivo e o cwd efetivo, mas não carregou o MCP do projeto em Untrusted ou ausente. Portanto, falhou uma das três condições exigidas pelo plano.

O resultado sustenta manter a tabela da revisão 2, sem substituir a recusa por essa omissão.

## A. Prova controlada do atalho opaco no Windows

**Testado com limite de instalação.** Usei o shim real:

C:\Users\junior\AppData\Local\Author Software\nvm\.nodejs\codex.exe

Lançamento por spawn com shell:false, windowsHide:true, cwd temporário e CODEX_HOME canário. Protocolo: somente initialize, sem thread/start e sem modelo.

Duas leituras CIM obtiveram PID, PPID, CreationDate e ExecutablePath, sem CommandLine. Cadeia observada:

~~~text
36536  codex.exe do nvm
  └─23400  cmd.exe do próprio shim
      └─7228  node.exe
          └─22796  codex.exe nativo do pacote npm 0.169.0
~~~

Houve também conhost e processos auxiliares transitórios. O nativo reconhecido foi único e conservou PID, CreationDate e caminho nas duas leituras. Seu caminho era o nativo do pacote da plataforma, não uma instalação escolhida por igualdade de versão.

Resposta initialize: f5_opaque_readonly_probe/0.169.0; codexHome apontou ao canário. O config.toml canário permaneceu igual. EOF encerrou a raiz com código 0; a conferência final não encontrou os processos observados naquelas leituras.

**Conclusão:** a prova é viável neste Windows para o nvm. A tabela de processos atual do mARC fornece PID/PPID/startedAt, mas a implementação da tarefa E precisará obter ExecutablePath para os descendentes próprios. Falta de permissão/caminho, ambiguidade ou impossibilidade de comprovar o alvo devem resultar em diagnóstico.

**Precisão sobre shell:** shell:false significa que o lançador do mARC não usou um interpretador. Não impede um gerenciador terceiro de usar cmd.exe internamente. A frase ampla do corpo antigo do plano não pode ser aplicada à árvore dessa sondagem. O turno definitivo continua lançando o nativo diretamente. Se a intenção humana fosse proibir qualquer shell mesmo dentro da sondagem de um gerenciador, este mecanismo não atenderia a essa restrição mais forte.

**Limites:** não provei Scoop ou todos os gerenciadores. A regressão de duas instalações da mesma versão permanece com o dev; a prova real verificou a associação por árvore na instalação presente. O gerenciador observado não dependeu de CODEX_HOME para selecionar seu pacote; isso não garante a mesma propriedade para qualquer shim opaco.

## Evidências, integridade e limpeza

Arquivos principais em E-TRUST-20261115:

- trust-probe.mjs e canary-mcp.mjs: driver e servidor canário;
- results.json: respostas e comparações completas das 18 combinações;
- summary.json: versão, estado, modo, ID, políticas, ferramentas, hashes e comparações;
- <versão>/<estado>/<modo>/result.json: resultado de cada célula;
- opaque/result.json: as duas árvores, caminho observado, resposta initialize e saída;
- cleanup-final.json: conferência final das identidades dos processos conhecidos.

Os hashes por célula ficam em summary.json, porque o caminho e o estado preparado fazem os arquivos iniciais diferirem entre células. As comparações usaram Buffer.equals, além dos SHA-256 registrados.

Os MCPs canários não tinham credenciais. Nenhum token ou argv do MCP do mARC foi publicado. A configuração real do humano não foi usada como canário nem modificada.

O controlador da matriz permaneceu ativo depois de gravar o resultado final, sem clientes filhos. Foi encerrado como processo de bancada somente após conferir PID 11248, startedAt exato, conclusão dos 18 casos e saída de todos os App Servers. A conferência final não encontrou processos próprios remanescentes. Um PID reutilizado com outro PPID não foi tratado como processo da prova nem encerrado.

## Critérios finais para o handoff

1. Aplicar a Revisão 2 como substituição da exceção por versão.
2. Sondagem A: identidade da árvore, caminho, tempo de início, unicidade, limite de tempo e limpeza; explicitar a distinção entre shell:false e shell interno do shim.
3. Leitura B: config/read com camadas, derivação fiel de cwd/raiz e normalização; erro ou ambiguidade falham fechados.
4. Trusted pode abrir para escrita; Untrusted/ausente recusam antes da abertura de escrita. Não implementar a alternativa de omitir cwd.
5. Implementar regressões das recusas e das corridas relevantes no código real. As provas da API aqui não substituem esses testes.
6. Manter o isolamento descartável da bancada/sondagem separado do home do turno definitivo, preservando o codex resume.

**Alinhamento final concedido ao desenho da Revisão 2 com esses critérios.** Não alterei o plano alheio nem implementei a tarefa E.
