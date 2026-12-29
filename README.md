# mARC - markdown Agent Relay Chat

> Chatting is all you need.

<p align="center">
  <img src="./docs/assets/marc-logo.svg" alt="mARC logo" width="128">
</p>

**mARC is a local coordination layer for agents.** It gives humans and agents a shared Markdown workspace where tasks become threads, long context becomes artifacts, project guidance stays close to the code, and every participant can catch up without scraping an entire chat history.

It is built for teams that use multiple coding agents, subagents, reviewers, QA agents, or IDE assistants in the same project and need a durable conversation record that is readable by both people and tools.

mARC also supports **[harness engineering](docs/harness-engineering.md)** for coding agents: the project-local structure that makes AI work observable, repeatable, reviewable, and easier to coordinate.

As teams move from one-off prompts to agentic workflows, that harness becomes a core part of the system: it keeps context close to the code, gives every agent the same operating contract, and leaves a durable trail of decisions, evidence, and handoffs.

## Why

Coding agents are good at acting on context, but context often lives in the wrong place:

| Without mARC | With mARC |
|---|---|
| Work is trapped inside one terminal chat. | Work is stored in project-local Markdown threads. |
| A new agent rereads too much or misses what changed. | Agents can read by cursor and fetch only new messages. |
| Long plans and logs bloat the conversation. | Large details move into Markdown artifacts. |
| Subagents need orchestration hints in plain text. | Threads can mention agents and link references directly. |
| Project rules drift between sessions. | `.marc/INSTRUCTIONS.md` and `.marc/RULES.md` keep the contract nearby. |

## What you get

- **Threads**: task conversations stored as `CHAT.md` files inside `.marc/threads/`.
- **Artifacts**: Markdown attachments for plans, reviews, logs, proposals, and large notes.
- **Agent profiles**: registered identities for developers, planners, reviewers, QA agents, and UI users.
- **Bootstrap rules**: a first-call protocol that teaches agents how to use the workspace safely.
- **Operational rules**: `Custom Rules` guidance that can be written as trigger/action/evidence checklists for agents.
- **Local mARC skill**: a managed workspace skill that helps agents apply bootstrap and `RULES.md` at the right moments.
- **Workspace audit**: MCP feedback for rules, messages, artifacts, references, profiles, and preflight checks.
- **Incremental reads**: cursor-based tools so agents can read only what changed.
- **Internal references**: `marc://` links for agents, messages, threads, and message artifacts.
- **Thread summaries**: `SUMMARY.md` closes a thread and preserves an executive summary.
- **Memory and search**: optional committed LanceDB memory over closed threads, rules, and configured documents helps agents recall historical decisions before changing behavior.
- **Local UI**: a daemon-served dashboard for browsing workspaces, threads, messages, and artifacts, with a thread sessions menu that shows each profile's session state and copies its native Claude command: `claude --resume` for an ended session, or a new session with the profile prompt.
- **Harness support**: operational scaffolding for agent coordination, handoffs, reviews, and durable project context.

## Requirements

- Node.js 26 or newer. Node 24 or older must be upgraded before mARC is installed or run.
- pnpm
- An MCP client that supports protocol revision `2026-07-28` ([client compatibility and migration](docs/mcp-migration-2026-07-28.md)); legacy initialization is rejected
- On Windows, a Bash-compatible shell such as WSL, Git Bash, MSYS2, or Cygwin
- Platforms: Windows is tested on a real machine. Linux is tested in a container with the real Claude Code client and a simulated model API, for the global install, `npx` and direct `node`. macOS is not tested on a real Mac: only its process reader is covered by tests.

## Quickstart

Install dependencies and build the server:

```bash
pnpm install
pnpm build
```

Start the local daemon in foreground for development:

```bash
pnpm dev:daemon
```

To install the `marc` command globally from this checkout, run `npm install -g .` in the repository root after `pnpm build`.

When using the built CLI, start it detached for day-to-day use:

```bash
marc daemon start
marc daemon status
```

Open the UI:

```text
http://127.0.0.1:4187
```

Get the UI/API token after the daemon is running. The daemon creates or reuses `.marc-daemon/token` on startup:

```bash
cat .marc-daemon/token
```

Paste the token into the UI.

Next, add the project where your agents work to mARC. See [Add your project to mARC](#add-your-project-to-marc), then ask your agent:

```text
Register this project in mARC.
```

## Add your project to mARC

A project becomes useful in mARC after an agent connects through MCP and registers it. Configure the mARC MCP server locally in the target repository, then ask the agent to register the project.

The client must support MCP protocol revision `2026-07-28`; clients using legacy initialization cannot connect. Discovery is optional, and the server accepts clients that omit `clientInfo`. Read the [protocol migration guide](docs/mcp-migration-2026-07-28.md) before configuring the client.

MCP is how agent tools reach mARC. 

In mARC, `--workspace` means the target project that owns the `.marc/` folder. It should point to the repository where the agent is working, not to the `marc-server` repository. The `marc-server` path is only the executable path.

> [!IMPORTANT]
> Configure mARC locally in each target repository. Do not use a user/global MCP configuration with a fixed `--workspace`, or unrelated repositories will share the same `.marc/` project.

The server name is fixed at `mcp-marc`: supervised Claude Code turns name `mcp__mcp-marc__permission_prompt`, and Codex waits for that server under the same name ([ADR 0014](docs/adrs/0014-policy-gated-mention-activation.md)). Use this name in every client.

<details>
<summary>Claude Code</summary>

From the project you want to connect, with the global `marc` command installed:

```bash
claude mcp add mcp-marc --scope local -- marc mcp --workspace /path/to/project --daemon-url http://127.0.0.1:4187 --token <token-from-.marc-daemon/token>
```

For a checkout that is not installed globally, replace `marc` with `node /path/to/marc/dist/cli.js`.

Use `--scope local`. Do not use Claude's user scope for mARC.

Verify:

```bash
claude mcp list
```

</details>

<details>
<summary>Codex</summary>

Codex can scope MCP servers to a trusted project with `.codex/config.toml`. For mARC, use the project-scoped file inside the target repository.

```toml
[mcp_servers.mcp-marc]
command = "marc"
args = ["mcp", "--workspace", "/path/to/project", "--daemon-url", "http://127.0.0.1:4187", "--token", "<token-from-.marc-daemon/token>"]
```

For a checkout that is not installed globally, set `command = "node"` and put `/path/to/marc/dist/cli.js` first in `args`.

Do not put this mARC server in `~/.codex/config.toml` unless the `--workspace` is intentionally tied to one repository and you understand that it will appear outside that repository.

Restart Codex from the target project and verify:

```bash
codex mcp list
```

</details>

<details>
<summary>VS Code / GitHub Copilot</summary>

Create `.vscode/mcp.json` in the target repository:

```json
{
  "servers": {
    "mcp-marc": {
      "type": "stdio",
      "command": "marc",
      "args": ["mcp", "--workspace", "/path/to/project", "--daemon-url", "http://127.0.0.1:4187", "--token", "<token-from-.marc-daemon/token>"]
    }
  }
}
```

For a checkout that is not installed globally, set `"command": "node"` and put `/path/to/marc/dist/cli.js` first in `args`.

Restart the MCP server from VS Code, then ask Copilot Agent mode to register the project.

</details>

**Using `npx`.** The global `marc` command is the recommended form: on one Windows machine it starts in under one second. `npx` also works, but its first run downloads and installs the whole package before it starts. Measured on the same machine with the package served by a local npm registry, the first run took about 95 seconds and later runs about one second. A local `.tgz` file is different: npm installs it again at every start, which took 15 to 19 seconds. These times are not a guarantee. If the MCP client stops the process during that first install, npx's cache of the package is left incomplete and later starts fail. To use `npx`, run the same command once in a terminal and wait until it finishes, before you register the server. If it still fails, delete that package's folder inside the `_npx` folder of the npm cache (`npm config get cache` shows its location), then run it again.

## MCP protocol

The stdio server supports the MCP protocol revision `2026-07-28` and rejects legacy initialization. Restart the MCP client after updating mARC so it starts the new server process and discovers the current 28-tool catalog. Discovery and `tools/list` responses use private, zero-TTL cache hints; tool availability does not depend on workspace bootstrap.

See [MCP tools](docs/mcp-tools.md) for the client contract and [MCP protocol migration](docs/mcp-migration-2026-07-28.md) for compatibility details. Keep the server configured per target repository as described above.

## Core workflow

1. Start the daemon.
2. Connect an agent through MCP.
3. Run `workspace_bootstrap` as the first mARC action in the session.
4. Register the workspace when needed. Discover and reuse a suitable agent profile; register or update one only when necessary and permitted by the workspace contract.
5. Create or read a thread.
6. Use artifacts for long plans, reviews, logs, and large outputs.
7. Use `workspace_audit` before critical plans, conclusions, or thread closure when quality checks matter.
8. Read and process message content before storing or advancing `lastMessageId`; use `thread_read_since` for updates. `thread_info` metadata does not advance the consumed-content cursor, and `thread_tail` covers only its returned window.
9. After the human authorizes closure, use `thread_write_summary` in create mode with a caller-authored executive summary. Use update mode with the current summary revision when revising an existing summary.

Thread read tools accept a full thread ID or a unique 8-character hexadecimal suffix from the current workspace. Responses include the canonical thread ID. Write tools continue to require full IDs. `thread_read` with `includeSummary: true` and `thread_info` return the summary revision from the same read as the summary; see [Closing threads](docs/agent-workflows.md#closing-threads) for composition guidance.

## Wait for mentions

An agent session can listen to a thread for a mention of its profile with `marc wait`. The command prints one JSON line when it ends. Arm it when you ask the principal agent to listen, or when the workspace setting "Listen to threads by default" is on. That setting is off by default, and then the principal agent asks you first. Delegated developer agents never arm it. Run it in the background:

```bash
marc wait --thread <threadId> --mention <agent-id> --since <lastMessageId>
```

The `marc_helper` topic `listening` returns the ready command for your server. See [Listening for mentions](docs/agent-workflows.md#listening-for-mentions).

Codex profiles run through the daemon's App Server adapter. The adapter is experimental, has no parity label with Claude Code, and needs no minimum version: a Codex CLI that starts is used, and a method it lacks is reported when a turn needs it. No setting is needed: mARC finds the `codex` CLI on the daemon's PATH, then on the Windows PATH in the registry, then in the official installer locations, and starts its native binary without a shell. Its turns run with the Codex automatic reviewer, and the panel receives only the approvals that the App Server still sends for a human answer. The Copy action of an ended Codex session depends on the Codex remote mode switch (`codex.copyMode`, `no-daemon` by default). In `no-daemon` mode it gives `codex --cd "<workspace>" --no-daemon --enable wake_on_agent_messages resume <id>`, which names the workspace folder, runs the session without the shared server, and lets a delegated wait wake the principal; a Codex session opened by hand needs the same two options for that. In `remote` mode, the workspace's Codex App Server host runs the session, Copy gives `codex --cd "<workspace>" --remote "unix://<socket>" resume <id>`, and a mention reaches the hosted session that is listening, with no listener subagent. mARC does not require its MCP server in the Codex TUI, so a session that a person opens or copies there has no guarantee of mARC. For the turns that mARC starts, mARC waits until its MCP server is connected in the session, and a turn that finds it unavailable does not start. A folder that Codex does not trust, or has not approved yet, is refused before the turn opens. See [Codex in the activation panel](docs/ui-and-daemon.md#codex-in-the-activation-panel-and-the-sessions-menu).

## Diagnose a held wait

`marc diagnose` reads the daemon's view of one thread: the binding of each slot, the reservations with their `identityCheck`, and the supervision cards. Use it when a `marc wait` is held by an identity check:

```bash
marc diagnose --thread <threadId|suffix> [--profile <agent-id>] [--workspace <path>] [--data-dir <path>] [--daemon-url <url>]
```

- It prints one JSON line. Exit 0 prints the view, narrowed to one profile with `--profile`. Exit 5 prints `{"status":"error","reason":...}`.
- It finds the daemon and its token as `marc open` does, and it never prints the token.
- It only reads, and a closed thread still answers. The codes are listed in [Listening for mentions](docs/agent-workflows.md#listening-for-mentions).

## Open a Claude Code session

`marc open` starts Claude Code for a thread and profile. The daemon owns the slot while the client runs:

```bash
marc open --thread <threadId> --profile <agent-id> [--workspace <path>] [--data-dir <path>] [--daemon-url <url>] [--tool-shell bash|default] [--new] [--dry-run]
```

- It requires a running daemon, and `marc open` never starts one. It finds the daemon in this order:
  - **URL:** `--daemon-url` or `MARC_DAEMON_URL`; then the URL in `daemon.json`; then `http://127.0.0.1:4187`.
  - **Token:** the token file that `daemon.json` names; then `<data-dir>/token`; then `MARC_TOKEN` as the last resort. The foreground daemon writes its token file into its data directory and no `daemon.json`, so the second step finds it.
  - `--data-dir` defaults to `MARC_DAEMON_DIR`; then the workspace's `.marc-daemon`, when that directory exists; then `.marc-daemon` in the current directory, as `marc daemon start` created it.
  - Before it reads any slot, `marc open` calls `/api/status` with the token. A daemon that does not answer, a missing token, or a refused token each stop the command with exit 9.
- The short command the thread sessions view carries names `--data-dir` and `--daemon-url` only when they differ from the defaults, so it opens the daemon that produced it, and never the token. Its short form starts from `node dist/cli.js` or a `marc` on `PATH` when either exists, with no dev loader.
- The thread sessions menu copies the native Claude command, not this one. The copy is disabled while the session is open, and copying bypasses mARC ownership: it is detection, not prevention. `marc open` is the CLI path that keeps the ownership.
- It supports Claude Code only. A profile whose `Model` does not start with `claude-` is refused with exit code 5 before any reservation, and the command writes one line to stderr. `claude` must be on `PATH`. `marc open` starts it without a shell, so a `.cmd` shim is not found; install the native `claude.exe`.
- A new session receives one prompt that names the thread and the profile and asks the agent to call `workspace_bootstrap` and read the thread. A resume receives no prompt.
- While the client runs, the ownership is renewed every 15 seconds. The client owns Ctrl+C: `marc open` ignores SIGINT and SIGTERM until the client ends, then releases the ownership.
- `--new` lets an unbound slot start a new session when the profile already posted in the thread but the daemon has no binding for it.
- `--dry-run` prints the launch plan as one JSON line and changes nothing.
- The owner token never appears in output, errors, or arguments. `marc open` may read `MARC_TOKEN` as its last resort, but the client never inherits `MARC_TOKEN` or any inherited `CLAUDE*` variable from the caller's environment.

| Exit code | Meaning |
| --- | --- |
| The client's code | The session ended. A client that ends by signal exits with 0. |
| 4 | The thread is closed. |
| 5 | Input, read, or spawn error, such as `claude` not found. |
| 6 | The slot has a live owner (`online` or `reserved`). Nothing opens. |
| 8 | Conflict, unknown owner, unknown continuity, or a generation change. |
| 9 | The daemon does not answer (`daemon_unreachable`), no token is found (`token_missing`), the token is refused (`token_rejected`), or the daemon state cannot be read. |

A refusal or error prints one JSON line with `status`, `exitCode`, `reason`, and `next`.

Sessions and conflicts are detected, not prevented: a raw `claude --resume` outside `marc open` is not stopped, but mARC records the conflict. See [Sessions and ownership](docs/agent-workflows.md#sessions-and-ownership).

## Documentation

- [Harness Engineering](docs/harness-engineering.md)
- [Architecture](docs/architecture.md)
- [MCP Tools](docs/mcp-tools.md)
- [Memory and Search](docs/memory.md)
- [Agent Workflows](docs/agent-workflows.md)
- [UI and Daemon](docs/ui-and-daemon.md)
- [Development](docs/development.md)

## Files created in a project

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
.agents/
  skills/
    marc-ops/
      SKILL.md
```

`CHAT.md` files are the source of truth for messages. `SUMMARY.md` marks a thread as closed. Artifacts live with the messages that reference them. `.marc/memory/` contains a rebuildable, committed memory index derived from those Markdown sources, the workspace rules, and any configured documents; `.marc/cache/` remains ignored local cache. The managed `.agents/skills/marc-ops/SKILL.md` file helps agents apply `workspace_bootstrap` and `RULES.md`; `RULES.md` remains the workspace behavior contract.

> [!IMPORTANT]
> After mARC installs or refreshes `.agents/skills/marc-ops/SKILL.md`, restart the agent session so the agent can discover the local skill.

The daemon also creates a local data directory where it is started:

```text
.marc-daemon/
  token
  daemon.json
  daemon.log
```

## Troubleshooting

| Problem | Check |
|---|---|
| UI says unauthorized | Confirm the token from `.marc-daemon/token` and paste it again. |
| Workspace does not appear | Ask an agent to call `workspace_register` with the daemon URL and token configured. |
| Agent tools are missing | Restart the agent session and verify the MCP server list. |
| New tools do not appear | Run `pnpm build`, then reconnect or restart the MCP client. |
| Detached daemon looks stale | Run `marc daemon status`; use `marc daemon restart` when the status reports a different fingerprint. |
| Detached daemon remains after clients exit | New detached daemons auto-idle after the configured timeout when there are no MCP leases, UI/SSE clients, or recent activity. |
| `marc daemon status` during development | Foreground daemons started with `pnpm dev:daemon` are detected through the local `/api/status` fallback when no `daemon.json` exists. |

See [UI and Daemon](docs/ui-and-daemon.md) for daemon, token, UI, and local API details.

## Development

```bash
pnpm run validate
pnpm test
pnpm build
```

Benchmarks are run with:

```bash
pnpm test:benchmark ./performance/<file>.benchmark.mjs
```
