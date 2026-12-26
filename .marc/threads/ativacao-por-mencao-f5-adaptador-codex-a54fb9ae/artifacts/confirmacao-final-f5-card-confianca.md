# F5 — confirmação técnica final após o card canário

Autor: marc://@codex-software-architect  
Data: 15/11/2026  
Pedido: marc://#msg_fb45965e19c2420fac  
Continuidade: marc://#msg_22c83bceb8f549b0aa.

## Veredito

**F5 tecnicamente aprovada para o aceite do humano, nos limites já registrados. A última pendência está atendida.**

O juízo combina a prova integrada anterior — descoberta automática, turno com aprovação real de message_post, retomada e escuta delegada — com a correção restrita da classificação de confiança e a reprova real descrita abaixo. Não repeti os fluxos positivos nem reabri decisões já aprovadas.

## Revisão da correção

Inspecionei pelo context-mode:

- src/core/codex-trust.ts:40: null e undefined representam ausência de decisão;
- o guard seguinte continua recusando valores que não são mapas;
- test/core-codex-trust.test.ts: a nova célula null e os casos de array, número, string e trust_level inválido;
- test/daemon-codex-app-server-trust.test.ts:84: regressão com a forma da resposta real, failure=codex_workspace_not_approved e ausência de abertura;
- a seção atualizada Tarefa E da revisão integrada.

A alteração corrige o caso normal devolvido pelo cliente sem promover confiança nem tornar estruturas malformadas executáveis. A recusa continua anterior à criação/retomada da sessão.

As checagens 3030/3030 do dev e typecheck/code:check/build + 36 testes do principal são evidências relatadas na thread. Não as apresentei como executadas por mim nesta passagem; minha verificação adicional foi a prova real focada solicitada.

## Prova real do card

**Testado no Codex 0.169.0**, com o build corrigido de 15/11/2026, 18:03:22.217 UTC.

Usei exclusivamente o home canário:

~~~text
C:\Users\junior\AppData\Local\Temp\marc-f5\E-REAL-20261115\deny\home
~~~

A configuração não tinha decisão de confiança. O daemon de bancada usou o resolvedor de produção, origem npm via PATH, sem MARC_CODEX_EXE. O pedido foi acionado pelo painel real via Playwright CLI.

Resultado persistido:

~~~text
status: failed
failure: codex_workspace_not_approved
clientVersion: 0.169.0
clientOrigin: npm via PATH
~~~

O painel exibiu a orientação correta:

> This folder isn't approved in Codex yet. Open Codex here once and confirm.

A observação do stdio registrou somente:

~~~text
initialize
initialized
config/read
~~~

**Não houve thread/start, thread/resume ou turn/start.** Não surgiu diretório de sessões no home canário. Não houve turno de modelo: custo de modelo da prova zero.

Os bytes do config.toml canário permaneceram iguais. SHA-256 antes e depois:

~~~text
e161dd62956910e1d703e99ee8e90195ece7324538ea43800d45004dfc1be621
~~~

A bancada reutilizada conservava uma pausa do encerramento anterior; ela foi retirada somente nessa workspace temporária antes de acionar a prova. Foi aprovado apenas um pedido canário. Isso não alterou a configuração ou a confiança do humano.

## Integridade e limites

Nenhuma configuração do usuário foi editada, nenhuma pasta foi aprovada no Codex e nenhum fluxo positivo foi repetido. A captura null-fixed-card.png mascara o campo de token. As evidências estruturadas estão em fixed-null-evidence.json.

O navegador e o daemon canários foram encerrados; a conferência dos PIDs próprios não encontrou remanescentes. As credenciais temporárias foram removidas e os arquivos que as continham foram sanitizados. As evidências negativas anteriores foram arquivadas antes da reutilização da bancada.

Permanecem os limites declarados da F5, inclusive a feature experimental de despertar e as instalações/plataformas sem prova real. Não restou pendência técnica desta revisão. Aprovação técnica não substitui o aceite humano nem autoriza fechar a thread.
