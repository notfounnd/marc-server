import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import { slotKey } from "../src/core/session-slots.js";
import { appendMessageInWorkspace } from "../src/core/threads.js";
import { registerAgent } from "../src/core/workspace.js";
import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import {
  ARCHITECT,
  registered,
  send,
  workspaceWithThread
} from "./daemon-session-http-fixtures.js";
import type {
  CodexResolution,
  CodexResolverPort
} from "../src/daemon/codex-resolver.js";
import { MINUTE_MS, parseReply } from "./daemon-supervision-fixtures.js";
import {
  FAKE_APP_SERVER,
  fixturePorts,
  START_MS,
  type Run
} from "./daemon-supervision-codex-harness.js";
import {
  cardFor,
  startWith,
  stateOf,
  waitForCards,
  type Clock,
  type TurnThread
} from "./daemon-supervision-turn-fixtures.js";
import { FAKE_THREAD_ID, readLog } from "./daemon-codex-app-server-fixtures.js";

/** A Codex architect of the workspace: its Client line names the App Server, its model the turn's model. */
const CODEX = "codex-e2e-architect";
const POLICY = { enabled: true, attemptCap: 2, pendingTtlMinutes: 1440 };

/** The executable the daemon reads at each turn: a test changes it between mentions, as an operator would. */
/** The resolver's answer: the native path when found, and nothing at all when the CLI is missing. */
type Executable = { path: string; resolution: "found" | "missing" };

const RESOLUTIONS: Record<
  Executable["resolution"],
  (executable: Executable) => CodexResolution
> = {
  found: (executable) => ({
    status: "resolved",
    nativePath: executable.path,
    origin: "native via PATH",
    packageEnv: {}
  }),
  missing: () => ({ status: "diagnostic", detail: "no codex candidate exists" })
};

function resolverFor(executable: Executable): CodexResolverPort {
  return {
    resolve: async () => RESOLUTIONS[executable.resolution](executable)
  };
}

/** The OS table of the test: the App Server processes still alive, with the start instant the card records. */
function liveTable(run: Run): ProcessTablePort {
  return {
    list: async () => ({
      status: "available",
      rows: run.children
        .filter((child) => child.exitCode === null && child.signalCode === null)
        .map((child) => ({ pid: child.pid ?? 0, ppid: 1, startedAt: START_MS }))
    })
  };
}

type Setup = { thread: TurnThread; run: Run; executable: Executable };

async function setup(
  t: { after(fn: () => unknown): void },
  initial: string
): Promise<Setup> {
  const clock: Clock = { ms: START_MS, timers: [], launches: 0, children: [] };
  const run: Run = {
    scenario: "success",
    logFile: await tempLogFile(),
    children: [],
    probe: "fixture",
    trust: "trusted",
    missingMethod: "",
    mcpState: "connected",
    spawnArgs: []
  };
  const executable: Executable = { path: initial, resolution: "found" };
  const daemon = await startWith(
    clock,
    { turn: fixturePorts(run), codexResolver: resolverFor(executable) },
    liveTable(run)
  );
  t.after(() => daemon.close());
  t.after(() => {
    for (const child of run.children) child.kill();
  });
  const ws = await workspaceWithThread();
  await registered(daemon, ws.info);
  await registerAgent(ws.root, {
    id: CODEX,
    role: "architect",
    model: "gpt-6.1-sol",
    client: "codex",
    description: "Codex architect for the supervised turn end-to-end test."
  });
  const base = `/api/workspaces/${ws.info.id}/threads/${ws.threadId}/activation`;
  await send(daemon.baseUrl, "PUT", `${base}/policy`, POLICY);
  clock.ms = START_MS + 2 * MINUTE_MS;
  const thread: TurnThread = {
    daemon,
    clock,
    info: ws.info,
    root: ws.root,
    threadId: ws.threadId,
    base,
    held: []
  };
  return { thread, run, executable };
}

async function tempLogFile(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-e2e-"));
  return path.join(dir, "messages.jsonl");
}

/** A mention of the Codex architect, passed once, so its card is awaiting confirmation or already starts. */
async function mentionCodex(thread: TurnThread): Promise<string> {
  thread.clock.ms += MINUTE_MS;
  const message = await appendMessageInWorkspace(thread.info, thread.threadId, {
    agentId: ARCHITECT,
    body: `Please review marc://@${CODEX} now.`,
    role: "architect"
  });
  await thread.daemon.server.supervision.passAll();
  return message.id;
}

async function approve(thread: TurnThread, messageId: string): Promise<string> {
  const reply = await send(
    thread.daemon.baseUrl,
    "POST",
    `${thread.base}/supervision/approve`,
    {
      messageId,
      recipient: CODEX
    }
  );
  return parseReply(reply).decision as string;
}

/** Waits until the card of the message ends, and returns it. */
async function endedCard(
  thread: TurnThread,
  messageId: string
): Promise<SupervisionRecord> {
  const records = await waitForCards(thread, (all) =>
    all.some(
      (record) =>
        record.messageId === messageId &&
        (record.status === "done" || record.status === "failed")
    )
  );
  return cardFor(records, messageId);
}

function slotOf(thread: TurnThread): string {
  return slotKey({
    workspaceId: thread.info.id,
    threadId: thread.threadId,
    profile: CODEX
  });
}

test("a Codex mention is approved once, runs its turn, and a later mention resumes the recorded thread on its own", async (t) => {
  const { thread, run } = await setup(t, FAKE_APP_SERVER);
  const first = await mentionCodex(thread);
  assert.equal(await approve(thread, first), "started");
  const card = await endedCard(thread, first);
  assert.equal(card.status, "done");
  assert.deepEqual(card.outcome?.tokens, {
    input: 1000,
    cachedInput: 400,
    output: 50
  });
  assert.equal(card.outcome?.costUsd, undefined);

  const state = await stateOf(thread);
  const binding = state.slots[slotOf(thread)];
  assert.equal(binding?.nativeSessionId, FAKE_THREAD_ID);
  assert.equal(binding?.nativeSessionPending, undefined);

  const second = await mentionCodex(thread);
  const resumed = await endedCard(thread, second);
  assert.equal(resumed.status, "done");
  assert.equal(resumed.turn?.auto, true);
  const log = readLog(run.logFile);
  const resume = log.find((message) => message.method === "thread/resume");
  assert.equal(
    (resume?.params as { threadId?: string } | undefined)?.threadId,
    FAKE_THREAD_ID
  );
});

test("with no Codex CLI found the card fails as codex_cli_missing, and once one is found the next mention starts", async (t) => {
  const { thread, run, executable } = await setup(t, FAKE_APP_SERVER);
  executable.resolution = "missing";
  const first = await mentionCodex(thread);
  assert.equal(await approve(thread, first), "started");
  const failed = await endedCard(thread, first);
  assert.equal(failed.status, "failed");
  assert.equal(failed.outcome?.failure, "codex_cli_missing");
  assert.equal((await stateOf(thread)).slots[slotOf(thread)], undefined);

  executable.resolution = "found";
  const second = await mentionCodex(thread);
  const started = await endedCard(thread, second);
  assert.equal(started.status, "done");
  assert.equal(
    readLog(run.logFile).some((message) => message.method === "turn/start"),
    true
  );
});
