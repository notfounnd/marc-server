import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { STOP_GRACE_MS } from "../src/core/activation-turn-timeout.js";
import {
  runAppServerTurn,
  type AppServerRunContext
} from "../src/daemon/codex-turn-executor.js";
import { slotKey } from "../src/core/session-slots.js";
import type { TokenTotalsRecord } from "../src/core/session-slots.js";
import { FAKE_THREAD_ID, readLog } from "./daemon-codex-app-server-fixtures.js";
import { waitUntil } from "./wait-until.js";
import {
  cardOf,
  harnessOf,
  methodsOf,
  openRequestsOf,
  PENDING,
  RUN_ID,
  SLOT,
  START_MS,
  THREAD_ID,
  WORKSPACE_ID
} from "./daemon-supervision-codex-harness.js";

test("a new Codex thread starts with thread/start and no thread id, and records the id it returns", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  const log = readLog(harness.run.logFile);
  const start = log.find((message) => message.method === "thread/start");
  const params = start?.params as Record<string, unknown> | undefined;
  assert.equal(params?.threadId, undefined);
  assert.equal(JSON.stringify(log).includes(PENDING), false);
  const binding = harness.state.file.slots[slotKey(SLOT)];
  assert.equal(binding?.nativeSessionId, FAKE_THREAD_ID);
  assert.equal(binding?.nativeSessionPending, undefined);
  assert.equal(cardOf(harness.state)?.status, "done");
  assert.equal(methodsOf(log).includes("turn/start"), true);
  const turn = log.find((message) => message.method === "turn/start");
  assert.ok(JSON.stringify(turn?.params).includes("You are the mARC profile"));
});

test("the completed turn records its token delta, its declines and the baseline, and no dollar cost", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  const card = cardOf(harness.state);
  assert.deepEqual(card?.outcome?.tokens, {
    input: 1000,
    cachedInput: 400,
    output: 50
  });
  assert.equal(card?.outcome?.costUsd, undefined);
  assert.equal(card?.outcome?.denials, 0);
  const baseline: TokenTotalsRecord | undefined =
    harness.state.file.slots[slotKey(SLOT)]?.lastTokenTotal;
  assert.deepEqual(baseline, { input: 1000, cachedInput: 400, output: 50 });
});

test("a resumed thread uses thread/resume with the recorded id and the token delta from its baseline", async (t) => {
  const harness = harnessOf(t, {
    plan: {
      mode: "resume",
      sessionId: FAKE_THREAD_ID,
      lastTokenTotal: { input: 400, cachedInput: 100, output: 20 }
    },
    binding: {
      nativeSessionId: FAKE_THREAD_ID,
      nativeSessionPending: undefined,
      lastTokenTotal: { input: 400, cachedInput: 100, output: 20 }
    }
  });
  await runAppServerTurn(harness.context);
  const log = readLog(harness.run.logFile);
  assert.equal(methodsOf(log).includes("thread/resume"), true);
  assert.equal(methodsOf(log).includes("thread/start"), false);
  const turn = log.find((message) => message.method === "turn/start");
  assert.ok(JSON.stringify(turn?.params).includes("New message from "));
  assert.equal(
    JSON.stringify(turn?.params).includes("You are the mARC profile"),
    false
  );
  assert.deepEqual(cardOf(harness.state)?.outcome?.tokens, {
    input: 600,
    cachedInput: 300,
    output: 30
  });
});

test("a Codex CLI that the resolver cannot find fails the card as codex_cli_missing before any process starts", async (t) => {
  const harness = harnessOf(t, { resolution: "missing" });
  await runAppServerTurn(harness.context);
  assert.equal(harness.run.children.length, 0);
  const card = cardOf(harness.state);
  assert.equal(card?.status, "failed");
  assert.equal(card?.outcome?.failure, "codex_cli_missing");
  assert.equal(card?.outcome?.detail, "no codex candidate exists");
  // The pending binding names no session, so its slot is free again for the next mention.
  assert.equal(harness.state.file.slots[slotKey(SLOT)], undefined);
});

test("an executable that does not exist fails the card as client_missing with the invalid detail", async (t) => {
  const harness = harnessOf(t, {
    executable: path.join(os.tmpdir(), "codex-does-not-exist.exe")
  });
  await runAppServerTurn(harness.context);
  assert.equal(harness.run.children.length, 0);
  assert.equal(
    cardOf(harness.state)?.outcome?.detail,
    "codex_executable_invalid"
  );
});

test("losing the owner before the thread id is recorded starts no turn and fails the card", async (t) => {
  const harness = harnessOf(t, {
    binding: { owner: { ownerToken: "someone-else" } }
  });
  await runAppServerTurn(harness.context);
  const log = readLog(harness.run.logFile);
  assert.equal(methodsOf(log).includes("turn/start"), false);
  assert.equal(cardOf(harness.state)?.status, "failed");
  assert.equal(cardOf(harness.state)?.outcome?.failure, "error");
  // Another owner holds the binding now, so this run leaves it untouched.
  assert.equal(
    harness.state.file.slots[slotKey(SLOT)]?.owner.ownerToken,
    "someone-else"
  );
});

test("a failed turn ends the card as an error, and an end of the transport as a crash", async (t) => {
  const failed = harnessOf(t, { scenario: "failed" });
  await runAppServerTurn(failed.context);
  assert.equal(cardOf(failed.state)?.outcome?.failure, "error");

  const eof = harnessOf(t, { scenario: "eof" });
  await runAppServerTurn(eof.context);
  assert.equal(cardOf(eof.state)?.outcome?.failure, "crashed");
});

test("a turn stopped at its deadline is interrupted and ends the card as a timeout", async (t) => {
  const harness = harnessOf(t, {
    scenario: "interrupt",
    deadlineMs: Date.now() + 100
  });
  const timers = manualTimersOf(harness.context);
  const turn = runAppServerTurn(harness.context);
  // The deadline is the only timer armed at 100 ms or less: the test fires it once the turn is running.
  await until(() => timers.some((timer) => !timer.cleared && timer.ms <= 100));
  timers.find((timer) => !timer.cleared && timer.ms <= 100)?.fire();
  await turn;
  const log = readLog(harness.run.logFile);
  assert.equal(methodsOf(log).includes("turn/interrupt"), true);
  assert.equal(cardOf(harness.state)?.outcome?.failure, "timeout");
});

test("the registry holds the running process from its start until its end", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  assert.equal(harness.registry.removed.includes("run-codex-1"), true);
  assert.equal(harness.registry.active?.pid !== undefined, true);
  assert.equal(harness.registry.active?.clientStartedAt, START_MS);
});

test("a version answer that is not codex-cli does not block the turn: the version is metadata, and no probe refusal ends the card", async (t) => {
  const harness = harnessOf(t, { probe: "wrong-version" });
  await runAppServerTurn(harness.context);
  assert.notEqual(
    cardOf(harness.state)?.outcome?.failure,
    "codex_probe_failed"
  );
  assert.notEqual(
    cardOf(harness.state)?.outcome?.failure,
    "codex_capability_missing"
  );
});

test("a shim whose controlled probe refuses fails the card as codex_probe_failed with the probe's own detail, and no process starts", async (t) => {
  const harness = harnessOf(t, {
    resolver: {
      resolve: async () => ({
        status: "diagnostic",
        detail: "0 native descendants",
        probeFailed: true
      })
    }
  });
  await runAppServerTurn(harness.context);
  assert.equal(harness.run.children.length, 0);
  const card = cardOf(harness.state);
  assert.equal(card?.status, "failed");
  assert.equal(card?.outcome?.failure, "codex_probe_failed");
  assert.equal(card?.outcome?.detail, "0 native descendants");
});
test("an approval waits for the panel: a deny from the panel answers decline, and the turn still completes", async (t) => {
  const harness = harnessOf(t, { scenario: "approval-command" });
  const turn = runAppServerTurn(harness.context);
  const [request] = await openRequestsOf(harness, 1);
  harness.permissions.decide({
    workspaceId: WORKSPACE_ID,
    threadId: THREAD_ID,
    requestId: request.requestId,
    decision: "deny"
  });
  await turn;
  const log = readLog(harness.run.logFile);
  const answer = log.find((message) => message.id === 9001);
  assert.deepEqual(answer?.result, { decision: "decline" });
  const card = cardOf(harness.state);
  assert.equal(card?.status, "done");
  assert.equal(card?.outcome?.denials, 1);
});

test("a resume that finds an active writer fails the card as active_writer, with no new session", async (t) => {
  const harness = harnessOf(t, {
    scenario: "resume-active-writer",
    plan: { mode: "resume", sessionId: FAKE_THREAD_ID },
    binding: {
      nativeSessionId: FAKE_THREAD_ID,
      nativeSessionPending: undefined
    }
  });
  await runAppServerTurn(harness.context);
  const log = readLog(harness.run.logFile);
  assert.equal(methodsOf(log).includes("thread/start"), false);
  assert.equal(cardOf(harness.state)?.outcome?.failure, "active_writer");
  assert.equal(
    harness.state.file.slots[slotKey(SLOT)]?.nativeSessionId,
    FAKE_THREAD_ID
  );
});

type ManualTimer = { ms: number; fire: () => void; cleared: boolean };

/** Replaces the run's timers with ones the test fires by hand, so the grace period needs no real wait. */
function manualTimersOf(context: AppServerRunContext): ManualTimer[] {
  const timers: ManualTimer[] = [];
  context.ports = {
    ...context.ports,
    setTimer: (fire, ms) => {
      const timer = { ms, fire, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      (handle as ManualTimer).cleared = true;
    }
  };
  return timers;
}

function timerNear(timers: ManualTimer[], ms: number): ManualTimer | undefined {
  return timers.find(
    (timer) => !timer.cleared && Math.abs(timer.ms - ms) < 5_000
  );
}

/** Polls until the condition holds. The condition is the test's; the poll only yields to the event loop. */
async function until(condition: () => boolean): Promise<void> {
  await waitUntil(condition, { timeoutMs: 5_000, intervalMs: 10 });
}

test("a turn the App Server ignores after its interrupt is killed at the end of the grace period", async (t) => {
  const harness = harnessOf(t, {
    scenario: "interrupt-ignored",
    deadlineMs: Date.now() + 60_000
  });
  const timers = manualTimersOf(harness.context);
  const turn = runAppServerTurn(harness.context);
  await until(() => timerNear(timers, 60_000) !== undefined);
  timerNear(timers, 60_000)?.fire();
  await until(() =>
    methodsOf(readLog(harness.run.logFile)).includes("turn/interrupt")
  );
  await until(() => timerNear(timers, 60_000 + STOP_GRACE_MS) !== undefined);
  timerNear(timers, 60_000 + STOP_GRACE_MS)?.fire();
  await turn;
  const server = harness.run.children.at(-1);
  assert.ok(server?.exitCode !== null || server?.signalCode !== null);
  assert.equal(cardOf(harness.state)?.outcome?.failure, "timeout");
});

/** The marker of the run in each stdio server of the fixture: the HTTP server and the dotted name get none. */
const STDIO_MARKERS = {
  "mcp_servers.fake-stdio.env.MARC_SUPERVISOR_RUN_ID": RUN_ID,
  "mcp_servers.fake-stdio-plain.env.MARC_SUPERVISOR_RUN_ID": RUN_ID
};

test("a new thread sends the marker to each stdio MCP server, leaves out HTTP and the dotted name, and keeps the reasoning effort", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  const start = readLog(harness.run.logFile).find(
    (message) => message.method === "thread/start"
  );
  const config = (start?.params as { config: Record<string, unknown> }).config;
  assert.equal(config.model_reasoning_effort, "high");
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(config).filter(([key]) => key.startsWith("mcp_servers."))
    ),
    STDIO_MARKERS
  );
});

test("a resumed thread sends the same markers on thread/resume, with no reasoning effort", async (t) => {
  const harness = harnessOf(t, {
    plan: {
      mode: "resume",
      sessionId: FAKE_THREAD_ID,
      lastTokenTotal: { input: 400, cachedInput: 100, output: 20 }
    },
    binding: {
      nativeSessionId: FAKE_THREAD_ID,
      nativeSessionPending: undefined,
      lastTokenTotal: { input: 400, cachedInput: 100, output: 20 }
    }
  });
  await runAppServerTurn(harness.context);
  const resume = readLog(harness.run.logFile).find(
    (message) => message.method === "thread/resume"
  );
  const params = resume?.params as {
    threadId: string;
    config?: Record<string, unknown>;
  };
  assert.equal(params.threadId, FAKE_THREAD_ID);
  assert.deepEqual(params.config, STDIO_MARKERS);
});
