import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  policyCandidate,
  validatePolicy,
  type ActivationPolicy
} from "../src/core/activation-policy.js";
import { writeThreadPolicy } from "../src/core/activation-policy-store.js";
import { registerAgentInWorkspace } from "../src/core/agents.js";
import { appendMessage, initWorkspace } from "../src/core/workspace.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { runWaitCommand } from "../src/cli-wait-command.js";
import { CLOCK_ISO } from "./daemon-thread-state-fixtures.js";
import {
  removeWorkspace,
  workspaceWithThread
} from "./daemon-session-http-fixtures.js";

const CODEX_PROFILE = "codex-architect";
const UNTAGGED_PROFILE = "gpt-untagged";
const CLAUDE_PROFILE = "claude-dev";
const REFUSAL =
  "Mentions wake Codex only with the thread activation policy on. Do not arm a wait for this thread; tell the human in one line.";

type Printed = {
  status: string;
  exitCode: number;
  messageIds?: string[];
  sessionLock?: string;
  granted?: unknown[];
  held?: unknown[];
  refused?: unknown[];
  next: string;
};

/** A wait over the real command, with the daemon unreachable: any contact would show as daemon_unavailable. */
async function waitFor(
  root: string,
  threadId: string,
  since: string,
  mention: string
): Promise<{ done: Promise<number>; lines: string[] }> {
  const lines: string[] = [];
  const done = runWaitCommand(
    {
      workspace: root,
      thread: threadId,
      mention,
      since,
      session: "session-under-test",
      "data-dir": path.join(root, "no-daemon"),
      "daemon-url": "http://127.0.0.1:1",
      "timeout-minutes": "2"
    },
    {
      sessionDefault: undefined,
      print: (line) => lines.push(line),
      env: {},
      daemonWindowMs: 0
    }
  );
  return { done, lines };
}

function printedOf(lines: string[]): Printed {
  return JSON.parse(lines.join("")) as Printed;
}

async function seededWorkspace(t: { after(fn: () => unknown): void }): Promise<{
  root: string;
  info: WorkspaceInfo;
  threadId: string;
  since: string;
}> {
  const ws = await workspaceWithThread();
  t.after(() => removeWorkspace(ws.root));
  const info = await initWorkspace(ws.root);
  const before = await appendMessage(ws.root, ws.threadId, {
    agentId: "ui-user",
    role: "user",
    body: "Start."
  });
  return { root: ws.root, info, threadId: ws.threadId, since: before.id };
}

/** A Codex architect profile that declares its client, as a registered Codex profile does. */
async function registerCodexProfile(info: WorkspaceInfo): Promise<void> {
  await registerAgentInWorkspace(info, {
    id: CODEX_PROFILE,
    role: "architect",
    model: "gpt-6.1-sol",
    description: "Codex architect profile for the wait refusal test.",
    client: "codex"
  });
}

async function postMentionOf(
  root: string,
  threadId: string,
  profile: string
): Promise<void> {
  await appendMessage(root, threadId, {
    agentId: "claude-software-architect",
    role: "architect",
    body: `Please review marc://@${profile}.`
  });
}

async function policyFile(
  root: string,
  threadId: string,
  enabled: boolean,
  revision: string,
  info: WorkspaceInfo
): Promise<void> {
  const result = validatePolicy(
    policyCandidate({ enabled }, revision, CLOCK_ISO)
  );
  const policy = (result as { ok: true; policy: ActivationPolicy }).policy;
  await writeThreadPolicy(info, threadId, policy);
  const file = path.join(root, ".marc", "threads", threadId, "policy.json");
  assert.ok(await fs.stat(file));
}

async function invalidPolicyFile(
  root: string,
  threadId: string
): Promise<void> {
  const directory = path.join(root, ".marc", "threads", threadId);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, "policy.json"), "{ not json");
}

/** The refusal has no lock, no reservation and no daemon contact: its JSON carries none of those fields. */
function assertPolicyOffRefusal(line: Printed): void {
  assert.deepEqual(
    [
      line.status,
      line.exitCode,
      line.messageIds,
      line.sessionLock,
      line.granted,
      line.held,
      line.refused,
      line.next
    ],
    [
      "codex_listening_policy_off",
      11,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      REFUSAL
    ]
  );
}

test("a Codex profile with no activation policy file exits 11 before any lock, reservation or daemon contact", async (t) => {
  const ws = await seededWorkspace(t);
  await registerCodexProfile(ws.info);
  await postMentionOf(ws.root, ws.threadId, CODEX_PROFILE);

  const wait = await waitFor(ws.root, ws.threadId, ws.since, CODEX_PROFILE);
  const code = await wait.done;

  const line = printedOf(wait.lines);
  assert.equal(code, 11);
  assertPolicyOffRefusal(line);
});

test("a Codex profile with the policy disabled exits 11 and writes no reservation", async (t) => {
  const ws = await seededWorkspace(t);
  await registerCodexProfile(ws.info);
  await policyFile(ws.root, ws.threadId, false, "rev-off", ws.info);
  await postMentionOf(ws.root, ws.threadId, CODEX_PROFILE);

  const wait = await waitFor(ws.root, ws.threadId, ws.since, CODEX_PROFILE);
  const code = await wait.done;

  assert.equal(code, 11);
  assertPolicyOffRefusal(printedOf(wait.lines));
});

test("an invalid policy file counts as off for a Codex profile and exits 11", async (t) => {
  const ws = await seededWorkspace(t);
  await registerCodexProfile(ws.info);
  await invalidPolicyFile(ws.root, ws.threadId);
  await postMentionOf(ws.root, ws.threadId, CODEX_PROFILE);

  const wait = await waitFor(ws.root, ws.threadId, ws.since, CODEX_PROFILE);
  const code = await wait.done;

  assert.equal(code, 11);
  assertPolicyOffRefusal(printedOf(wait.lines));
});

test("a Codex profile with the policy on keeps the current governed flow: no daemon answers, so exit 9", async (t) => {
  const ws = await seededWorkspace(t);
  await registerCodexProfile(ws.info);
  await policyFile(ws.root, ws.threadId, true, "rev-on", ws.info);
  await postMentionOf(ws.root, ws.threadId, CODEX_PROFILE);

  const wait = await waitFor(ws.root, ws.threadId, ws.since, CODEX_PROFILE);
  const code = await wait.done;

  const line = printedOf(wait.lines);
  assert.deepEqual(
    [code, line.status, line.exitCode],
    [9, "daemon_unavailable", 9]
  );
});

test("a Claude profile with no policy file keeps the manual flow and the mention is released with exit 0", async (t) => {
  const ws = await seededWorkspace(t);
  await postMentionOf(ws.root, ws.threadId, CLAUDE_PROFILE);

  const wait = await waitFor(ws.root, ws.threadId, ws.since, CLAUDE_PROFILE);
  const code = await wait.done;

  const line = printedOf(wait.lines);
  assert.deepEqual([code, line.status, line.exitCode], [0, "mention", 0]);
});

test("a profile without a Client line keeps the manual flow even with a GPT model: the client is not guessed", async (t) => {
  const ws = await seededWorkspace(t);
  await registerAgentInWorkspace(ws.info, {
    id: UNTAGGED_PROFILE,
    role: "architect",
    model: "gpt-6.1-sol",
    description: "GPT architect profile with no Client line."
  });
  await postMentionOf(ws.root, ws.threadId, UNTAGGED_PROFILE);

  const wait = await waitFor(ws.root, ws.threadId, ws.since, UNTAGGED_PROFILE);
  const code = await wait.done;

  const line = printedOf(wait.lines);
  assert.deepEqual([code, line.status, line.exitCode], [0, "mention", 0]);
});
