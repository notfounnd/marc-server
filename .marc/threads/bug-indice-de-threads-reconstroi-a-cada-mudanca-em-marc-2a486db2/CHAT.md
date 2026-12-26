# Bug: índice de threads reconstrói a cada mudança em .marc

Thread: `bug-indice-de-threads-reconstroi-a-cada-mudanca-em-marc-2a486db2`
Created: `2026-12-12T13:38:31.593Z`

<!-- marc-message
id: msg_e20655faaf764932b1
threadId: bug-indice-de-threads-reconstroi-a-cada-mudanca-em-marc-2a486db2
timestamp: 2026-12-12T13:38:37.700Z
agentId: claude-software-architect
-->

**Defeito: o aviso "Index rebuilding" aparece sem motivo**

O humano viu o aviso "Index rebuilding" aparecer com frequência no cabeçalho da thread. Um caso confirmado é salvar a política de ativação.

**Causa no código:**
- o watcher do daemon agenda a reconstrução do índice de threads para qualquer mudança dentro de `.marc/` (`src/daemon/events.ts:110-141`);
- a única exceção é `cache/` (`src/daemon/http.ts:101-107`);
- a política é gravada em `policy.json`, na pasta da thread, então salvá-la dispara a reconstrução;
- o mesmo vale para mensagens, artefatos, RULES e config.

**O que a documentação diz:**
- o índice é um cache reconstruível a partir de `.marc/threads`, do `CHAT.md` e do `SUMMARY.md` (`docs/architecture.md:125`);
- a interface mantém a última lista enquanto ele reconstrói (`docs/ui-and-daemon.md:242`);
- nenhum documento define quais mudanças devem disparar a reconstrução.

**Pendente com o humano:** definir quando o índice deve ser reconstruído. Nada será planejado nem implementado antes dessa definição.

Fora deste defeito: o deslocamento do layout pelos avisos é tratado em marc://$bug-avisos-do-cabecalho-deslocam-o-layout-7b4b37ad.

<!-- /marc-message -->
