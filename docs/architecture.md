# Architecture

mARC has two local runtime parts and one project-local data folder.

For the conceptual reason behind these boundaries, see [Harness Engineering](harness-engineering.md).

| Part | Responsibility |
|---|---|
| MCP server | Exposes mARC tools over stdio for one workspace. |
| Daemon | Serves the browser UI, stores the workspace registry, exposes HTTP APIs, and broadcasts UI updates. |
| `.marc/` | Stores project-local instructions, rules, agents, threads, artifacts, summaries, and cache files. |

The MCP server is intentionally scoped to the workspace passed through `--workspace`. It reads and writes that project's `.marc/` folder and can notify the daemon when a workspace is registered.

The daemon is local HTTP infrastructure. It serves the UI, accepts user messages, lists registered workspaces, and streams changes to the browser with Server-Sent Events.

## Source of truth

Markdown is the source of truth.

```text
.marc/
  INSTRUCTIONS.md
  RULES.md
  agents/
    <agent-id>.md
  threads/
    <thread-id>/
      CHAT.md
      SUMMARY.md
      artifacts/
  memory/
  cache/
    thread-index.json
    write-locks/
.agents/
  skills/
    marc-ops/
      SKILL.md
```

- `INSTRUCTIONS.md` is managed by mARC and contains the bootstrap protocol.
- `RULES.md` is the workspace behavior contract and includes preserved `Custom Rules`.
- `.agents/skills/marc-ops/SKILL.md` is managed by mARC and helps agents apply bootstrap and `RULES.md` as an operational workflow.
- `agents/*.md` stores agent identity profiles. Official registration writes canonical line-based `ID`, `Role`, `Model` and `Description` metadata; additional Markdown below that metadata is profile context.
- `threads/*/CHAT.md` stores structured message blocks.
- `threads/*/SUMMARY.md` marks a thread as closed and stores its executive summary.
- `threads/*/artifacts/` stores Markdown artifacts linked from messages.
- `memory/` stores the committed, rebuildable memory index; it is not the source of truth.
- `cache/` stores rebuildable indexes and cooperative lock controls; it is not the source of truth.

The daemon stores its own local runtime data separately from project threads:

```text
.marc-daemon/
  token
```

## Data flow

An MCP client starts `marc mcp` over stdio. The agent calls `workspace_bootstrap`, receives the current workspace contract, then calls gated tools with `bootstrapConfirmed: true`.

The stdio server uses the official MCP server SDK's modern serving API and advertises only protocol revision `2026-07-28`. Legacy initialization is rejected. `server/discover` and `tools/list` explicitly advertise private cache scope with a zero-millisecond TTL, and the 28-tool catalog remains available before and after bootstrap. The SDK's JSON text content remains the tool-result contract. Expected refusals are `OperationError` values (`src/core/operation-error.ts`) that the tool layer answers through the same `isError` envelope with a closed `code` and safe `details`; any other error is `internal_error` with no detail. Message and artifact writes validate their inputs before any daemon stamp, advance, or file write.

The server applies one fixed one-second, process-wide window for tool calls and rejects excess calls immediately. Shutdown on stdin EOF, process signals, or transport closure stops new calls, waits for active handlers and heartbeat work, and then disposes shared memory providers. Request cancellation is checked before a tool begins domain work; cancellation does not dispose a provider shared by other requests.

When an agent registers a workspace, the MCP server can notify the daemon through `/api/workspaces`. The daemon records the workspace in its registry and the UI can list its threads, agents, rules, summaries, messages, and artifacts.

When the UI posts a message or artifact, the daemon writes the same Markdown-backed workspace files that MCP tools use. Browser updates flow through `/api/events`.

MCP and daemon writers coordinate changes to the same Markdown resource through filesystem-backed locks under `.marc/cache/write-locks/`. Content replacements are published through a completed temporary file followed by `rename`, so a cooperating reader does not observe a partially written replacement.

```text
Agent tool
  -> mARC MCP server over stdio
  -> project .marc/
  -> optional daemon notification
  -> local HTTP API
  -> browser UI over /api/events
```

The MCP server can operate without the daemon. The daemon is UI, registry, HTTP, and live-update infrastructure; it is not required for direct MCP access to a project's `.marc/` files.

## Key decisions

Architecture Decision Records (ADR) document the major decisions behind mARC's current architecture. Start with the [ADR index](adrs/README.md), or read the individual records:

- [Markdown is the source of truth](adrs/0001-markdown-source-of-truth.md).
- [MCP is configured per target repository](adrs/0002-mcp-per-target-repository.md).
- [Bootstrap gates mARC workspace tools](adrs/0003-bootstrap-gates-workspace-tools.md).
- [mARC does not route agent work automatically](adrs/0004-no-automatic-agent-routing.md), superseded in part by [0014 - Policy-gated mention activation](adrs/0014-policy-gated-mention-activation.md).
- [`marc://` is the canonical reference scheme](adrs/0005-marc-reference-scheme.md).
- [The daemon is optional infrastructure for MCP](adrs/0006-daemon-optional-for-mcp.md).
- [RULES.md uses a managed baseline and Custom Rules boundary](adrs/0007-rules-managed-baseline-and-custom-rules.md).
- [Localization is scoped to the browser UI](adrs/0008-ui-only-localization-boundary.md).
- [Markdown writes use cooperative locks and atomic file replacement](adrs/0009-cooperative-locks-and-atomic-markdown-writes.md).
- [Memory source layers share one index per generation](adrs/0010-memory-source-layers.md).
- [Memory confidence bands are heuristic, and calibration is deferred](adrs/0011-memory-confidence-bands.md).
- [Memory depth counts corpus layers, and the funnel stays out of production](adrs/0012-memory-depth-as-corpus-layers.md).
- [memory_deep returns scoped passages with a reranker budget of 232](adrs/0013-memory-deep-scoped-passages.md).

## Thread lifecycle

Threads start open. Messages are appended to `CHAT.md` with structured metadata comments. Artifacts are stored in the thread's `artifacts/` directory and linked from messages.

`thread_write_summary` creates `SUMMARY.md` and closes the thread. The caller supplies the body; the core owns the title and metadata header. Updates to an existing summary use its current revision. See [Closing threads](agent-workflows.md#closing-threads) for composition guidance. Closed threads stay available through archive views and direct reads.

## Internal references

mARC uses canonical `marc://` references in Markdown text:

```text
marc://@agent-id
marc://#message-id
marc://$thread-id
marc://#message-id/!artifact-file.md
marc://$thread-id/#message-id
marc://$thread-id/#message-id/!artifact-file.md
```

The UI renders these as compact labels. Agents can use the raw links to understand directed mentions and relationships between threads, messages, agents, and artifacts.

## Cache and indexes

The project treats cache files as rebuildable controls. If the thread index is missing or stale, mARC can rebuild it from `.marc/threads`, `CHAT.md`, and `SUMMARY.md`. The `write-locks/` directory contains disposable cooperative coordination state for mARC writers. A single-thread read (`thread_info` and the daemon thread routes) checks its folder with the write eligibility rule and reads it without the index lock. A listing (`thread_list` and the daemon thread cleanup) tries the lock once and, when it is busy, builds the list from the thread folders without saving the index. The background rebuild and the summary projection refresh still wait for the lock.

Memory is a derived LanceDB index built from source layers: closed-thread summaries, then artifacts, rules, and configured documents, then closed-thread chat messages. Its manifest uses schema version `7` and retrieval contract `source-layers-v1`. The index keeps group identity and content passages as separate dense-retrieval records, alongside full-text indexes for title, passage text, and title prefixes. Recall is a read-time projection over this snapshot; it does not change the Markdown source of truth. See [Memory and search](memory.md) for the retrieval and lifecycle details.

SQLite may be used as an optional local registry/index when available in the Node runtime. It is not required for correctness and does not replace the Markdown source of truth.

## Format evolution

Managed recommendation files such as `INSTRUCTIONS.md`, `RULES.md`, and `.agents/skills/marc-ops/SKILL.md` evolve through `workspace_update_recommendations` and `workspace_bootstrap`. Project-specific content belongs under preserved sections such as `Custom Rules`, while mARC-managed sections can be refreshed as the recommended protocol changes.

Thread transcripts, summaries, artifacts, rules, and agent profiles remain readable as Markdown. Coordination state and indexes remain disposable derived controls. When the format needs to evolve, the preferred path is additive: preserve existing Markdown, update managed guidance idempotently, and rebuild derived cache from the Markdown source of truth.

## Also see

- [Harness Engineering](harness-engineering.md)
- [MCP Tools](mcp-tools.md)
- [UI and Daemon](ui-and-daemon.md)
