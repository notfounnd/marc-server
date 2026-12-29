# MCP tools

mARC exposes grouped MCP tool names in `{prefix}_{action}` format. Legacy aliases are intentionally avoided.

## Transport and protocol compatibility

The MCP command runs over stdio and serves only protocol revision `2026-07-28` through the official `@modelcontextprotocol/server` SDK. It rejects legacy initialization. Discovery requests use an `_meta` envelope with `io.modelcontextprotocol/protocolVersion` and `io.modelcontextprotocol/clientCapabilities`; `clientInfo` is optional. Clients may call `tools/list` without discovering first.

The server reports `name: "marc"` and the version from the package manifest. Discovery and tool-list results declare `resultType: "complete"`, `cacheScope: "private"`, and `ttlMs: 0`. All 28 tools are registered independently of bootstrap state. Bootstrap-gated calls return a JSON text result with `isError: true` and `error.code: "bootstrap_required"` until the caller confirms the current workspace bootstrap.

Unknown JSON-RPC methods or tool names use protocol errors. Tool input validation and domain failures return tool results with `isError: true`. An expected refusal returns `error.code`, a fixed `error.message`, and, for some codes, `error.details` with safe fields only: a rule name, a count, a limit, a stage, or a logical resource kind. It never carries a file path, a lock path, a message body, a token, or raw exception text. Any other failure returns `internal_error` with `Tool execution failed.`. The codes are:

| Code | When | Details |
|---|---|---|
| `message_rejected` | A message body is empty or over a limit. | `rule`, `value`, `limit`, and `threshold` for long lines |
| `thread_not_found` | The thread does not exist, or a write used a suffix. | `requirement: "full_thread_id"` for a suffix |
| `invalid_thread_id` | A thread ID contains path separators or traversal segments. | none |
| `artifact_name_invalid` | An artifact file name is not plain. | none |
| `agent_not_found` | `agent_read_profile` names a profile that does not exist. | none |
| `agent_profile_invalid` | `agent_register` gets a blank description. | `field` |
| `write_lock_timeout` | A write lock stayed busy before the write started. Retrying is safe. | `resource` (kind only) |
| `message_not_written` | The write did not start under a granted or unknown advance. Post again without `advanceTo`. After a granted advance, `stage` is the destination. After an unknown answer, `stage` is omitted and the message says to check the stage. | `stage` (granted only), `advance`, `cause` (`lock_timeout`, `thread_missing`, or `internal`), `nextStep` |
| `message_write_uncertain` | A failure after the append started, including a lock release that fails after it. Read the thread before posting again; the message may already be in `CHAT.md`. | `advance` and `stage` (granted or refused), `advance` only (unknown), none when no advance was asked |
| `memory_busy` | Another memory operation holds the lock. | none |
| `memory_not_prepared` | The query interpretation model is not prepared. | none |
| `memory_rebuild_required` | The index schema or embedding provider changed. Run a full rebuild. | none |
| `daemon_not_configured` | `workspace_unregister` has no daemon connection. | none |

Bootstrap, rate-limit, cancellation, and shutdown errors keep their existing codes: `bootstrap_required`, `rate_limited`, `request_cancelled`, and `server_shutting_down`. The process-wide limiter accepts up to 60 tool calls in each fixed one-second window; excess calls are rejected immediately and are not queued. See [the migration note](mcp-migration-2026-07-28.md) for wire examples and shutdown behavior.

## Bootstrap protocol

mARC must be configured per target repository. The CLI argument `--workspace` is the repository that owns the `.marc/` folder for that MCP server.

Do not configure mARC as a user/global MCP server with one fixed `--workspace`. That makes unrelated repositories share the same mARC project.

The first mARC action in a session or workspace should be:

```text
workspace_bootstrap
```

`workspace_bootstrap` initializes the workspace if needed, refreshes mARC recommendations, reads `INSTRUCTIONS.md`, reads `RULES.md`, and returns a payload that includes:

```json
{
  "bootstrap": {
    "confirmed": true,
    "nextInput": {
      "bootstrapConfirmed": true
    }
  },
  "agents": {
    "count": 1,
    "registered": [
      {
        "id": "<profile-id>",
        "role": "<role>",
        "model": "<model>",
        "description": "<profile description>"
      }
    ]
  }
}
```

After that, gated tools must be called with:

```json
{
  "bootstrapConfirmed": true
}
```

Reuse the current workspace contract while it remains known. Rerun `workspace_bootstrap` only when bootstrap context is missing, stale, or uncertain.

If a gated tool is called without the flag, it returns `bootstrap_required` and tells the agent to call `workspace_bootstrap`.

## Free tools

| Tool | Use |
|---|---|
| `workspace_bootstrap` | Start or recover mARC context for the current session. |
| `marc_helper` | Ask for tool guidance, examples, and efficient workflows. |
| `workspace_update_recommendations` | Refresh managed mARC guidance files without overwriting project-specific custom rules; this does not establish or restore bootstrap context. |

## Workspace tools

| Tool | Use |
|---|---|
| `workspace_register` | Initialize `.marc/` and register the project with the daemon when configured. |
| `workspace_unregister` | Remove this workspace from the daemon registry without deleting `.marc/`. |
| `workspace_info` | Return the workspace bound to this MCP process. |
| `workspace_read_rules` | Read `.marc/RULES.md`. |
| `workspace_status` | Read workspace health, including thread index and memory state. |
| `workspace_audit` | Audit mARC workspace content for structural compliance across rules, messages, artifacts, references, agents, and preflight checks. |

`workspace_audit` is an on-demand compliance tool. It does not run automatically for every message, it does not fix files, and it does not judge semantic quality. Use it before critical plans, before development, before conclusion, before closing a thread, or when a user asks for a structural quality check.

Supported scopes are `all`, `rules`, `messages`, `agents`, `references`, `artifacts`, and `preflight`. Use `threadId`, `messageId`, `severity`, and `maxFindings` to keep output compact.

The `rules` scope reports missing managed rule sections, malformed critical operational rules, and free-form `Custom Rules` sections that have not yet been converted to the recommended `Trigger`, `Do instead`, `Evidence`, and `Severity` format. Free-form rules remain compatible, but the audit reports them as improvement feedback for agents.

The audit reports objective issues such as missing artifact files, artifact references that were not attached in message metadata, malformed, unresolved, or non-linkable `marc://` references, and incomplete agent metadata. Semantic review of whether a plan is well reasoned belongs in a separate agent review flow, not in `workspace_audit`.

## Memory tools

| Tool | Use |
|---|---|
| `memory_prepare` | Prepare and validate all three local retrieval, reranking, and query-interpretation model caches without rebuilding the index. |
| `memory_status` | Check index health and model-file readiness without loading model weights. |
| `memory_rebuild` | Reconcile the committed LanceDB memory index by default. Pass `mode: "full"` only for an explicit full rebuild. |
| `memory_recall` | Interpret a query, search the indexed history, and return relevant references. It reads thread summaries by default, and `depth` adds the other layers. Pass `queryMode: "literal"` to bypass correction. |
| `memory_deep` | Return passages with provenance: the passages of one closed, indexed thread with `threadId`, or the passages of the groups that depth 2 admits without it. See [memory_deep in the memory guide](memory.md#memory_deep). |

Memory is derived from closed-thread summaries, artifacts, and chat messages, the workspace rules, and configured documents (see [source layers](memory.md#source-layers-and-provenance)). Agents should use `memory_recall` before proposing or developing behavior that may overlap prior decisions, then read any strongly matched thread before reopening or contradicting the historical decision.

Each recall hit may carry `sourceType`, `sourcePath`, and `authority`. These fields are optional and additive: clients that ignore unknown fields are unaffected. At the default depth `0` every hit is a summary, so `sourceType` is `summary`.

Every recall hit carries a heuristic confidence `band` (`high`, `medium`, or `low`). The band orders results relative to each other; it is not a probability of relevance. The response carries `abstained`, which is `true` only when the search ran and admitted no thread. It reflects admission and does not depend on `limit`. A recall that did not search, such as one on an unready index, reports `abstained: false`. An abstained search does not prove that no decision exists (see [search limits](memory.md#search-limits)).

`memory_recall` defaults to `queryMode: "auto"`. The response reports the original and effective queries. Automatic interpretation selects only from corpus-derived typo candidates and falls back to the original query on any model or protocol failure. Use `queryMode: "literal"` when the original spelling must be preserved.

Recall defaults to `limit: 5` and `depth: 0`. Depth accepts `0` through `2` and counts corpus layers: depth `d` searches every layer up to `d` (`0` summaries; `1` adds artifacts, rules, and documents; `2` adds chat messages). Depths `1` and `2` rerank the whole consolidated pool of the layers they search (each group's identity record and up to three passages), with no candidate budget. Depth `3` is rejected with the layer explanation. Depth does not relax semantic eligibility. Lexical matches cannot qualify a thread by themselves, but can reinforce ordering after semantic eligibility is established. `minScore` is not a supported recall input.

Each result reports `groupId` and `groupKind` (`thread`, `rules`, or `document`). `threadId` and `summaryPath` appear only for thread groups. `reference` follows the best evidence: a summary links to the thread, a chat message to the message, an artifact to the message and its file, and rules or documents to their source path. `nextActions` follow the group kind, and only thread groups suggest reading the thread. The response reports `layersSearched`, the layers that ran, and `rerankPairs`, the pairs sent to the reranker. A layer that the index does not hold is skipped.

### memory_deep

`memory_deep` returns passages with provenance. It is gated by `workspace_bootstrap` like the other memory tools.

Input:

- `query` (required): a non-empty string.
- `threadId` (optional): a full thread ID or an 8-character hexadecimal suffix. The thread must be closed and indexed. Without it, the call searches the depth-2 pool.
- `sourceTypes` (optional): a non-empty list of `summary`, `artifact`, `rules`, `document` or `chat`. With `threadId`, only `summary`, `artifact` and `chat` are accepted.
- `queryMode` (optional): `auto` (default) or `literal`, as in `memory_recall`.
- `limit` (optional): an integer from 1 to 20. The default is 5.

Output:

- `mode`: `scoped` with `threadId`, or `unscoped` without it. `query`, `interpretation`, `indexStatus`, `layersSearched` and `rerankPairs` follow the `memory_recall` contract.
- `results`: one hit per `passageId`. Each hit has `groupId`, `groupKind` (`thread`, `rules` or `document`), `sourceType`, `authority`, `passageId`, `recordId`, `reference`, `sourcePath`, `lineStart`, `lineEnd`, `passageOrdinal`, `matchedText` and `score`. It also has `threadId` for thread groups, and the optional `sectionTitle`, `messageId`, `agentId` and `artifactFileName` when the source has them. `groupBand` appears only in the unscoped mode. `score` is the reranker relevance, not a probability.
- `nextActions`: one action per distinct authority among the hits. `decision` calls for `thread_read`, `rule` and `document` name the file and the lines to review or open, `artifact` names the artifact to open, and `conversation` marks chat text as intermediate context. A stale index adds a `memory_rebuild` action first.
- `abstained`: unscoped mode only. It is `true` when the search ran and admitted no group.
- `scopePassages` and `scopeTruncated`: scoped mode only. `scopePassages` counts the thread's passages after the `sourceTypes` filter and before the budget. `scopeTruncated` is `true` when there are more than 232 of them.

Errors are returned as tool errors with `isError: true`:

- `thread_not_found`, `ambiguous_thread_id` and `invalid_thread_id` come from thread resolution, as in `thread_read`.
- `thread_not_closed`: the thread has no non-empty `SUMMARY.md`.
- `thread_not_indexed`: the thread is missing from the index. Run `memory_rebuild`.
- `invalid_source_types` and `invalid_limit`: the input is outside the allowed values.

A call that cannot search, because the index or the models are not ready or another memory operation holds the lock, returns empty `results` with the reason in `nextActions`, not an error.

With `threadId`, the reranking time grows with the passages reranked. In the marc-deep measurement, the 95th percentile of scoped calls was about 35 seconds on the reference machine ([ADR 0013](adrs/0013-memory-deep-scoped-passages.md)).

`memory_rebuild` accepts an optional `mode` input. Omitted or `"incremental"` reconciles only added, changed, or removed sources in every indexed layer. `"full"` rebuilds the complete derived snapshot. Both modes use the workspace batch-size setting and the same per-workspace rebuild lock.

Memory uses schema version `7` and retrieval contract `source-layers-v1`. An index built with schema `6` reports `incompatible`, and incremental rebuild refuses it until one full rebuild migrates it. Incremental rebuild requires a compatible generation; an absent or incompatible generation needs an explicit full rebuild. Rebuild readiness requires the retriever and reranker, while recall additionally requires the interpreter and an index in `ready` or `stale` state. Model preparation does not rebuild the index. Purge is available through the CLI and HTTP API, not as an MCP tool; it preserves the active memory generation and configured production models while removing unused data.

## Agent tools

| Tool | Use |
|---|---|
| `agent_register` | Create or update a profile when necessary and permitted by the workspace contract; returns whether it was `created`, `updated`, or `unchanged`. |
| `agent_list` | List registered agents concisely by default; pass `includeMarkdown: true` only when full profile Markdown is needed. |
| `agent_read_profile` | Read a registered agent profile. |

Inspect the bootstrap `agents.registered` inventory or call `agent_list` first, then reuse an appropriate profile when one exists. Create or update a profile only when needed and permitted by the current workspace contract. Do not assume a fixed profile ID or role catalog across workspaces.

`agent_register` writes canonical profile metadata. The header and `ID` are derived from the slugified `id`; `displayName` is ignored when sent by older clients.

Registration requires `id`, `role`, `model`, and `description`. An optional `client` (`claude-code` or `codex`) writes the profile's `Client:` line, which chooses the client adapter of a supervised turn; without it, the model prefix decides. `role` and `model` are normalized to lowercase with hyphens instead of spaces; model dots are preserved. `description` writes the first input line up to 160 characters. The result includes `id`, `status`, `created`, `alreadyExists`, and `updated`.

```markdown
# <profile-id>

ID: `<profile-id>`
Role: <role>
Model: <model>
Description: <profile description>
```

Structured reads treat profile metadata as line-based fields. Additional manual context in the profile Markdown belongs below the metadata block, is preserved when `agent_register` refreshes the profile, and is available through `agent_read_profile` or `agent_list` with `includeMarkdown: true`.

## Thread tools

| Tool | Use |
|---|---|
| `thread_create` | Create a new thread. |
| `thread_list` | List threads; supports `open`, `closed`, or `all`. |
| `thread_info` | Read metadata such as count, latest message ID, status, and summary availability; metadata does not prove message content was consumed. |
| `thread_read` | Read a transcript; Markdown is omitted by default to reduce token use. |
| `thread_read_since` | Read messages added after a stored `lastMessageId`. |
| `thread_tail` | Read the last N messages. |
| `thread_write_summary` | Create a caller-authored summary to close a thread, or update an existing summary with a revision check. |

### Advancing the stage with `message_post`

The lead of a thread is its focal point: the first architect author in `CHAT.md`, unless the human recorded another lead in the UI. Only the lead advances the stage, and it does so while posting: `message_post` takes an optional `advanceTo`, a fixed stage strictly ahead of the current one (`planning`, `execution` or `review`). The three stages are the macro fit of the RULES phases; the mARC gives the mechanism and the RULES give the process.

The MCP sends the identity fields of its session (`identity.fields()`), and the daemon verifies them against the lead's slot: the live process at the client's pid, the same start time, an online slot. The daemon judges everything inside the thread's queue: the policy and its authorization, the lead, the identity, the stage the agent saw, the budget of that stage, and the destination. A granted advance stamps the message with the destination and no cycle. The advance can skip stages; a skipped stage keeps its budget unused, which is not transferred. The last stage cannot be advanced, and an exhausted stage refuses the agent, but never the human.

The post is never blocked. The result carries `warnings`, an array with every warning of the post in order: the advance warning first, then a failed confirmation, each listed once. It also carries an `advance` field: `{ decision: "advanced", stage, reference }`, where `reference` is the message that carries the move, `{ decision: "refused", reason }`, or `{ decision: "unknown" }`. The warnings are:

- `stage_advance_refused`, with the reason in `advance.reason`: for example `not_lead`, `identity_unverified`, `stage_changed`, `stage_exhausted`, `not_ahead`, `last_stage`, or `policy_disabled` when the thread has no enabled policy. The message is written with its normal stamp, and no advance is confirmed.
- `stage_advance_unknown`, when the daemon does not answer within the 5-second limit or cannot be reached. The message is written with the stamp of the stage the thread stood on, and neither the post nor the advance is repeated.
- `activation_confirm_failed`, when a confirmation fails after the write. The message stays, and an advance whose confirmation failed reports `reference: null`.

The `advanceTo` value is free text in the schema on purpose: a value that is not a stage is refused by the daemon with a warning, so it never blocks the post. The `reference` of a granted advance is audit evidence, not proof of consensus: the architects still agree on the plan in the thread.

### Activation stamps on `message_post`

In a thread whose activation policy is enabled, `message_post` stamps the message with the stage and, when the author holds a granted reservation, its cycle. The stamp is prepared before the append and confirmed after it, with a 1.5-second limit on each daemon call. A granted advance replaces the stage with the destination and carries no cycle; the reservation of the earlier stage still stays debited and is answered by that message. The post is never blocked by the daemon. When the stamp cannot be prepared, the message is written without a stamp and the result carries `activation_stamp_unavailable` in `warnings`. When the stamp confirmation fails, the stamp stays and the result carries `activation_confirm_failed` in `warnings`. The input schema has no `stage` or `cycle` field: an agent never sets them. A thread without an enabled policy never contacts the daemon for a post.

### Thread summaries

When `thread_write_summary` creates the summary, it first asks the daemon for the thread's activity, with a 2-second limit, and records the answer in an `## Activity` section inside the core-owned header, before the separator. If a configured daemon cannot answer in time, the section says that the activity was not recorded, and the closure still goes through. With no daemon configured there is no section. An update keeps the section. The caller's body is placed after the separator and cannot change the header. The tool has no input for the activity: it is read from the daemon, not from the caller.

`thread_write_summary` accepts a full `threadId`, a non-empty Markdown `body`, and an optional `mode` (`create` by default or `update`). `body` contains only caller-authored content. The core owns the title from `CHAT.md`, canonical `Thread` and `Closed` metadata, and the header separator before the body. Creation writes that header and closes the thread; use create only after the human authorizes closure. See [Closing threads](agent-workflows.md#closing-threads) for canonical composition and closure guidance. Updates require `expectedSummaryRevision`, the lowercase SHA-256 revision returned by `thread_info` or `thread_read` with `includeSummary: true`. An update with an equivalent body returns `outcome: "unchanged"` before checking the supplied revision; a changed body must match the current revision. Create retries with the same body are unchanged; attempting to create different content over an existing summary returns `summary_exists`.

Updates accept legacy summaries with older or incomplete headers. On an intentional content change, the core writes a canonical header and preserves an existing valid close date; a legacy summary without `Closed` uses its prior file modification time. Equivalent retries preserve the existing bytes and modification time. Explicit invalid or contradictory metadata returns `metadata_invalid`.

The result includes the canonical `threadId` and `reference`, relative `summaryPath`, closed status and `closedAt`, the new or existing `summaryRevision`, an `outcome` of `created`, `updated`, or `unchanged`, and `projections`. The projection state reports whether the thread index is `updated` or `pending`, whether summary memory is `current`, `scheduled`, or `pending`, and any sanitized projection errors. The summary source remains committed if a derived projection fails.

`thread_info` includes `summaryRevision` when a summary exists. `thread_read` includes `summary` and its matching `summaryRevision` only when requested with `includeSummary: true`; a read without the summary does not return its revision. Write errors include `invalid_input`, `invalid_thread`, `thread_not_found`, `summary_exists`, `summary_not_found`, `revision_conflict`, `metadata_invalid`, `path_invalid`, and `write_failed`. A revision conflict reports the current revision so the caller can reread and decide whether to retry. Projection failures are reported separately and do not hide a committed source write.

### Thread ID resolution

`thread_read`, `thread_read_since`, `thread_info`, and `thread_tail` accept a full thread ID or a unique hexadecimal suffix of exactly eight characters. Full IDs match exactly and take priority. Suffix lookup compares the final segment after the last hyphen and accepts uppercase or lowercase hexadecimal characters.

Resolution scans thread directories in the current workspace, including open and closed threads. A candidate must be a directory with a regular `CHAT.md` file. Symbolic-link directories and symbolic-link `CHAT.md` files are excluded. The resolver does not use the derived thread index. Successful results include the canonical ID in `result.threadId`; `thread_info` also preserves its existing `id` field. This ID is present on `cursor_not_found` results as well.

The read tools return `isError: true` with `thread_not_found` when there is no match, `ambiguous_thread_id` when a suffix matches multiple threads, or `invalid_thread_id` when the input contains path separators or traversal segments. Ambiguity details include sorted canonical IDs in `error.details.candidates`. Writes require the full ID: `message_post` and `message_attach_artifact` refuse a suffix with `thread_not_found` and `details.requirement: "full_thread_id"`, and refuse an unknown full ID with `thread_not_found` before any write or folder creation.

## Supervisor tools

`permission_prompt` is the permission prompt tool of a supervised Claude Code turn: the turn names `mcp__mcp-marc__permission_prompt` in `--permission-prompt-tool`. No agent calls it. It is registered outside the bootstrap envelope, so its answer is the client's own contract: one text block whose JSON is `{"behavior":"allow"}` or `{"behavior":"deny","message":...}`, with no mARC envelope and no `structuredContent`.

The server name is fixed at `mcp-marc`: supervised Claude Code turns name `mcp__mcp-marc__permission_prompt`, and Codex waits for that server under the same name ([ADR 0014](adrs/0014-policy-gated-mention-activation.md)).

The tool finds its turn through the MCP process. The run identifier comes from the turn's environment (`MARC_SUPERVISOR_RUN_ID`), and the daemon checks that the caller is the turn's own child process. The tool sends the tool name and input to the activation panel and waits for the human's decision there. It never decides on its own. It denies with `timeout` after 10 minutes without an answer, with `denied by the user` when the human denies, and with `daemon_unavailable` when the daemon cannot be reached. A call outside a supervised turn is denied with `not a supervised turn`.

## Message and artifact tools

| Tool | Use |
|---|---|
| `message_post` | Append a structured Markdown message to a thread. |
| `message_attach_artifact` | Write a Markdown artifact under a thread's `artifacts/` folder. |

Use messages for concise status, decisions, and handoffs. Use artifacts for long plans, reviews, benchmark output, logs, or detailed analysis.

Message bodies are refused, never truncated. A body is refused with `message_rejected` when it is empty, over 2400 characters (trimmed), over 30 lines, or has more than 6 lines longer than 180 characters. Each refusal names its `rule` (`empty`, `chars`, `lines`, or `long_lines`) and reports the observed `value` and the `limit`; long lines also report the `threshold`. A refused `message_post` writes nothing and sends nothing to the daemon: it does not stamp or advance the thread.

`message_attach_artifact` checks the thread and the file name before it creates any folder. The thread must exist under its full ID. The file name must be plain: no folder separator (`/` or `\`), no drive or stream separator (`:`), not `.` or `..`, not blank, and not a Windows device name such as `CON` or `NUL`. A name that is not plain is refused with `artifact_name_invalid`, and the artifact is not written, so `CHAT.md` cannot be overwritten through a relative path.

## Session identity and presence

The daemon keeps a local view of which Claude Code session speaks for which profile in a thread. This view is observational in this phase: nothing is activated automatically.

| Tool | Use |
|---|---|
| `thread_listener` | Delegated Codex listener, for Codex calls only: `enroll` (helper), `confirm` and `revoke` (principal), `arm` (delegated helper, returns the wait id for `marc wait --wait-id`). Codex listens only while the thread's activation policy is on: with it off, `enroll`, `confirm` and `arm` are refused with `codex_listening_policy_off`, and `revoke` still works. A resumed principal's `confirm` takes over a free slot only when its own session and host match the enrollment, and a refused `confirm` writes nothing. For a Codex session that the daemon already serves, hosted or open without remote, `enroll`, `confirm` and `arm` are refused with `hosted_listening` or `queue_listening`, and nothing is written. The daemon judges each action. |

**Process identity in the lease.** Each MCP process reports its identity in the daemon lease, `PUT /api/leases/:clientId`:

- `nativeSessionId`, read from `CLAUDE_CODE_SESSION_ID`, and `client`, which is `claude-code` when that variable is present;
- `pid` and `ppid` of the MCP process, and `hostId`, the host name;
- `identifiedAt`, set when `workspace_bootstrap` succeeds. The lease renews at once after that point, not on the next 15-second tick.

The identity never contains a daemon or owner token. Invalid identity values are dropped from the lease.

**The client of an MCP process.** The client is the nearest Claude Code process above the MCP process in the process tree. Processes between them, such as a shell, `npx`, a package manager, the nvm `node` shim or `cmd`, need no proof and are skipped. The climb ends at the first Claude Code process and reads at most eight parents. A process that cannot be read or classified before a Claude Code process makes the identity undecidable, and the climb never skips it. The session ID never makes a chain acceptable.

Support of the process reader: Windows reads the process table once, through PowerShell, and is tested on a real machine. Linux reads `/proc` and is covered by tests on fake `/proc` data; it is tested in a container with the real Claude Code client and a simulated model API, for the global install, `npx` and direct `node`. macOS reads `ps` and has not been tested on a real Mac.

**Adoption after `message_post`.** After a successful `message_post`, the MCP process sends `POST /api/sessions/observe` in the background. The payload has `workspaceId`, `threadId`, `agentId`, `observedAt` (taken when the tool ran), and the identity. The tool result never waits for this call and never changes because of it. Adoption is best effort: a lost observation is resent by the next `message_post`.

**Adoption rules.** The daemon resolves the profile role from the workspace profile registry, not from the message `role` field:

- `developer` and `user` profiles, and profiles not in the registry, never adopt;
- a free slot is adopted with a new generation;
- the same verified instance refreshes the owner. After `/clear` it reconciles to the new session ID, keeping the generation and the owner token, and records `previousSessionId` and `sessionChangedAt`. The generation changes only when the owner changes (acquire or adoption), never on a session-ID change inside the same owner;
- another session while the owner is active records a conflict and keeps the owner;
- the single process that carries the bound session takes the owner once the previous owner is proven gone (`resumed`): a new generation, the previous owner token is dropped, and no conflict is recorded. Two processes with the session, an unverified identity, or a live reservation never resume;
- an observation older than the slot's last change is ignored.
- the client is the nearest Claude Code process above the MCP process, as the MCP read it at startup (its pid and start). The identity is accepted only when `claude agents --json` lists that pid. On Windows the listed start must follow the OS start of that pid by at least 1 ms, and one read of the process tree must then still find that pid as the nearest Claude Code process. On Linux and macOS the nearest Claude Code process is read again around a fresh listing, and it must be the same process in both reads. The session ID of the listed entry is used, so `/clear` keeps the identity.
- an inner Claude Code process that resumes the same session has its own pid and is its own instance: the session conflict rules decide, and the outer process stays bound;
- an origin that is lost or unavailable is unverified and never falls back to the direct parent. A body without an origin field, sent by an MCP process started before the origin existed, keeps the direct-parent rule;
- an MCP process whose `clientInfo` names a client other than `claude-code` has no Claude Code identity;
- a permission request (`POST /api/supervision/runs/:runId/permissions`) passes only when the daemon's own read finds that the nearest Claude Code process above the MCP pid is the supervised turn's process, with the turn's pid and the OS start recorded right after its spawn. An inner Claude Code process that inherits the run id is refused. An origin the MCP sent must name that same process. Wrappers between the MCP process and the turn are accepted.

**Authority and derived state.** `sessions.json` in the daemon data directory is the local authority for the link between a thread and profile and its native session. It is not a cache. Presence and slot state are derived from it and from live sources. The daemon is the only writer, through a serialized queue and an atomic rename. An unreadable or invalid file fails closed: every slot reads `unknown` with reason `registry_invalid`, writes are refused, and the file is never rewritten. A missing `sessions.json` beside its `sessions.meta.json` marker is a lost registry: the view reports status `invalid` with reason `registry_lost`, the slots read as above, and nothing is recreated until the human recovers it, as described in Sessions and ownership in the agent workflows guide.

**Scope of `claude agents --json`.** The daemon runs `claude agents --json` without `--all` and without a folder filter. The output lists all active Claude Code sessions of the user on this host, interactive and background. Entries without a `pid` are not live processes and are ignored.

**Slot states.** `unbound`, `online` (the owner's pid, startedAt and session match), `reserved` (acquired but no client yet), `ended` (only with proof that the owner and its session are gone), `unknown` (missing source, other host, or unproven identity), and `conflict`. A recorded conflict on an active owner wins over `online`.

**Routes.** `GET /api/workspaces/:id/threads/:threadId/sessions` returns the slots, warnings (`pending_mention`, `chain_limit` for architect cycles since the last user message, `awaiting_human`), and source status. `awaiting_human` carries `askedBy`, the author of its last request to the human. Each slot carries `openCommand`, the short `marc open` command, and `copyCommand`, the native Claude command the menu copies, for an ended or unbound slot only. A profile whose client is not supported has neither, and `copyBlockedReason` (`unsupported_client`) names why Copy is disabled. It never returns an owner token. `POST /api/sessions/acquire` returns the owner token only to the caller that acquires the slot. `heartbeat` and `release` require the owner token and generation; a refusal returns `409` and changes nothing. Adoption rules above apply to `observe`, which always answers `200`.

## Efficient reading pattern

For a new thread:

```text
thread_read(threadId, includeMessages: true)
```

Read and process the returned message content before storing `lastMessageId` for the last message consumed. `thread_info` reports metadata but does not advance this consumed-content cursor. `thread_tail` proves only that its returned window was read, not that earlier backlog was consumed.

For follow-up reads:

```text
thread_read_since(threadId, afterMessageId: "<stored-id>")
```

If `thread_read_since` returns `cursor_not_found` with `shouldReadFullThread: true`, tell the user the incremental cursor failed and read the full thread again with `thread_read`.

When the user provides a specific mARC thread, message, artifact, or agent reference as the source, read that source before broad workspace investigation.

## Typical agent flow

Before using these tools, confirm the MCP server was started for the repository you are acting on:

```text
marc mcp --workspace /path/to/target-project --daemon-url http://127.0.0.1:4187 --token <token-from-.marc-daemon/token>
```

```text
workspace_bootstrap
agent_list or inspect agents returned by workspace_bootstrap
agent_register, only when necessary and permitted by the workspace contract
memory_recall, when proposing or developing behavior
thread_read or thread_create
message_attach_artifact, when detail is long
message_post
workspace_audit, before critical plans or closure when quality checks matter
thread_info, when checking whether more work arrived
thread_read_since, when continuing with a stored cursor
```

## Helper topics

Use `marc_helper` when an agent needs examples instead of guessing. Topics include:

```text
overview
workspace
agents
threads
messages
artifacts
incremental_reading
ui_daemon
listening
all
```

The `listening` topic adds a `command` field and a `listeningDefault` field (`off` or `on`). The command is the `marc wait` command built from this server's Node runtime and workspace, ready to run in the background to listen for a mention of a profile. `listeningDefault` is the workspace listening default, read from `.marc/marc.config.json`, and it is `off` when the file is missing or unreadable. Only the principal agent arms a wait from it; a delegated developer never does. Its exit codes and rules are in [Listening for mentions](agent-workflows.md#listening-for-mentions).

## Also see

- [Harness Engineering](harness-engineering.md)
- [Agent Workflows](agent-workflows.md)
- [Architecture](architecture.md)
