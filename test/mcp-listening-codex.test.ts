import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SKILL } from "../src/core/marc-ops-skill.js";
import { marcHelper } from "../src/mcp/helper.js";
import { CODEX_LISTENING_NOTES } from "../src/mcp/helper-listening-text.js";
import { currentWaitRuntime } from "../src/mcp/listening-command.js";
import {
  LISTENING_VALIDITY,
  listenerReplyOf
} from "../src/mcp/listener-tool.js";

const POLICY_RULE =
  /^Codex: mentions wake the session only when the thread's activation policy is on\. With the policy off, do not listen, and say so to the human in one line when asked\.$/;

function textOf(result: unknown): string {
  return (result as { content: { text: string }[] }).content[0].text;
}

function listeningNotes(): string[] {
  const helper = marcHelper("listening", {
    workspaceRoot: "/srv/repo",
    runtime: currentWaitRuntime()
  }) as Record<string, unknown>;
  return helper.notes as string[];
}

test("the helper keeps the Claude flow sentence and points Codex to its notes", () => {
  const notes = listeningNotes();
  const claudeFlow = notes.find((note) =>
    note.startsWith("Use this flow only in Claude Code")
  );

  assert.equal(
    claudeFlow,
    "Use this flow only in Claude Code, the client verified to start a new turn when a background process ends. For Codex, follow the Codex notes in this topic. The command detects mentions in any client; only delivery to the model depends on the client."
  );
  assert.deepEqual(
    CODEX_LISTENING_NOTES.filter((note) => !notes.includes(note)),
    []
  );
});

test("the managed skill carries every Codex listening note verbatim", () => {
  assert.deepEqual(
    CODEX_LISTENING_NOTES.filter((note) => !WORKSPACE_SKILL.includes(note)),
    []
  );
  assert.doesNotMatch(WORKSPACE_SKILL, /In the Codex version tested/);
});

test("the Codex listening notes state the policy rule in one line, the governed flow, its opt-in and its limits", () => {
  const notes = CODEX_LISTENING_NOTES.join("\n");

  assert.equal(
    CODEX_LISTENING_NOTES.filter((note) => POLICY_RULE.test(note)).length,
    1
  );
  assert.match(
    notes,
    /an open Codex session gets its mentions from the daemon/
  );
  assert.match(notes, /with or without remote mode, so do not arm a listener/);
  assert.match(notes, /`queue_listening` or `hosted_listening`/);
  assert.match(notes, /`codex_listening_policy_off`/);
  assert.match(
    notes,
    /`codex --cd "<workspace>" --no-daemon --enable wake_on_agent_messages resume <id>`/
  );
  assert.match(
    notes,
    /an open Codex TUI on the thread's session gets mentions through the Codex queue, idle or busy/
  );
  assert.match(notes, /without any extra option/);
  assert.match(
    notes,
    /A Codex opened on a new session is not the thread's session/
  );
  assert.doesNotMatch(notes, /wake feature/);
  assert.doesNotMatch(notes, /depends on the experimental Codex feature/);
  assert.doesNotMatch(notes, /Without the feature/);
  assert.match(
    notes,
    /remote mode, the workspace's Codex App Server host runs the session/
  );
  assert.doesNotMatch(notes, /the human starts Codex with/);
  assert.doesNotMatch(notes, /Codex CLI 0\.1/);
  assert.match(notes, /Codex has no parity label with Claude Code/);
  assert.doesNotMatch(notes, /8-hour soak/);
  assert.doesNotMatch(notes, /listener subagent/);
  assert.doesNotMatch(notes, /notification helper/);
  assert.doesNotMatch(notes, /model-free/i);
});

test("the managed skill carries the policy rule as one line", () => {
  assert.match(
    WORKSPACE_SKILL,
    /^- Codex: mentions wake the session only when the thread's activation policy is on\. With the policy off, do not listen, and say so to the human in one line when asked\.$/m
  );
  assert.match(WORKSPACE_SKILL, /`codex_listening_policy_off`/);
});

test("a granted arm and a granted confirm carry the validity sentence in their body", () => {
  const armed = JSON.parse(
    textOf(
      listenerReplyOf("arm", {
        ok: true,
        status: 200,
        body: { decision: "armed", waitId: "wait-1" }
      })
    )
  ) as Record<string, unknown>;
  assert.equal(armed.decision, "armed");
  assert.equal(armed.waitId, "wait-1");
  assert.equal(armed.validity, LISTENING_VALIDITY);
  assert.match(
    LISTENING_VALIDITY,
    /valid only while this client process and its listener helper are alive/
  );
  assert.match(
    LISTENING_VALIDITY,
    /After closing, resuming or reopening the session, arm again/
  );
  const confirmed = JSON.parse(
    textOf(
      listenerReplyOf("confirm", {
        ok: true,
        status: 200,
        body: { decision: "confirmed" }
      })
    )
  ) as Record<string, unknown>;
  assert.equal(confirmed.decision, "confirmed");
  assert.equal(confirmed.validity, LISTENING_VALIDITY);
});

test("a revoke, a refusal and an unreachable daemon do not gain the validity field", () => {
  const revoked = JSON.parse(
    textOf(
      listenerReplyOf("revoke", {
        ok: true,
        status: 200,
        body: { decision: "revoked" }
      })
    )
  ) as Record<string, unknown>;
  assert.equal("validity" in revoked, false);
  const refused = listenerReplyOf("arm", {
    ok: true,
    status: 409,
    body: { decision: "refused", reason: "delegation_not_live" }
  });
  assert.equal(textOf(refused).includes(LISTENING_VALIDITY), false);
  const unreachable = listenerReplyOf("arm", {
    ok: false,
    error: "unreachable"
  } as never);
  assert.equal(textOf(unreachable).includes(LISTENING_VALIDITY), false);
});
