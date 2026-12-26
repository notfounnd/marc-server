import assert from "node:assert/strict";
import { test } from "node:test";
import { startCodexTurn } from "../src/daemon/codex-app-server-turn.js";
import type { CodexTurnOutcome } from "../src/daemon/codex-app-server-types.js";
import {
  cleanupRun,
  exitedLog,
  FAKE_THREAD_ID,
  FAKE_TURN_ID,
  paramsOf,
  PROMPT,
  readLog,
  SEEDED_THREAD_ID,
  spawnFakeAppServer,
  stopRun,
  turnRequest
} from "./daemon-codex-app-server-fixtures.js";

const TIMEOUT_MS = 15_000;

test(
  "thread/start carries the fixed policy, the reasoning effort and the prompt",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("success");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(run.streams, turnRequest()).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.equal(result.threadId, FAKE_THREAD_ID);
    assert.equal(result.turnId, FAKE_TURN_ID);
    assert.deepEqual(paramsOf(log, "initialize"), {
      clientInfo: { name: "marc", version: "0.0.0-test" },
      capabilities: { experimentalApi: true }
    });
    assert.equal(
      log.some(
        (message) =>
          message.method === "initialized" && message.id === undefined
      ),
      true
    );
    assert.deepEqual(paramsOf(log, "thread/start"), {
      cwd: "C:/work",
      sandbox: "workspace-write",
      approvalPolicy: "on-request",
      approvalsReviewer: "auto_review",
      model: "gpt-test",
      config: { model_reasoning_effort: "high" }
    });
    assert.deepEqual(paramsOf(log, "turn/start"), {
      threadId: FAKE_THREAD_ID,
      input: [{ type: "text", text: PROMPT, text_elements: [] }]
    });
  }
);

test(
  "thread/resume reopens the given thread under the same fixed policy",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("success");
    t.after(cleanupRun(run));
    const recorded: string[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        threadId: SEEDED_THREAD_ID,
        onThreadId: async (threadId) => {
          recorded.push(threadId);
        }
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.equal(result.threadId, SEEDED_THREAD_ID);
    assert.deepEqual(recorded, [SEEDED_THREAD_ID]);
    assert.equal(paramsOf(log, "thread/start"), undefined);
    assert.deepEqual(paramsOf(log, "thread/resume"), {
      threadId: SEEDED_THREAD_ID,
      cwd: "C:/work",
      sandbox: "workspace-write",
      approvalPolicy: "on-request",
      approvalsReviewer: "auto_review"
    });
    assert.deepEqual(paramsOf(log, "turn/start"), {
      threadId: SEEDED_THREAD_ID,
      input: [{ type: "text", text: PROMPT, text_elements: [] }]
    });
  }
);

test(
  "onThreadId runs after the thread is opened and before turn/start",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("success");
    t.after(cleanupRun(run));
    const methodsAtRecord: string[][] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onThreadId: async () => {
          methodsAtRecord.push(
            readLog(run.logFile).map((message) => String(message.method))
          );
        }
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.equal(methodsAtRecord[0]?.includes("thread/start"), true);
    assert.equal(methodsAtRecord[0]?.includes("turn/start"), false);
    assert.equal(
      log.some((message) => message.method === "turn/start"),
      true
    );
  }
);

test(
  "a rejected onThreadId ends the run as thread_id_not_recorded, with no turn/start",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("success");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onThreadId: async () => {
          throw new Error("store unavailable");
        }
      })
    ).result;
    const log = await stopRun(run);
    assert.equal(result.outcome, "thread_id_not_recorded");
    assert.equal(result.detail, "store unavailable");
    assert.equal(
      log.some((message) => message.method === "turn/start"),
      false
    );
  }
);

const STATUS_ROWS: readonly {
  name: string;
  scenario: string;
  outcome: CodexTurnOutcome;
}[] = [
  {
    name: "turn/completed with completed is the only success",
    scenario: "success",
    outcome: "completed"
  },
  {
    name: "turn/completed with failed stays failed, though the host exits 1",
    scenario: "failed",
    outcome: "failed"
  },
  {
    name: "turn/completed with an unknown status is never a success",
    scenario: "in-progress-status",
    outcome: "unknown_status"
  }
];

for (const row of STATUS_ROWS) {
  test(
    `the turn status decides the outcome: ${row.name}`,
    { timeout: TIMEOUT_MS },
    async (t) => {
      const run = spawnFakeAppServer(row.scenario);
      t.after(cleanupRun(run));
      const result = await startCodexTurn(run.streams, turnRequest()).result;
      await run.exited;
      assert.equal(result.outcome, row.outcome);
    }
  );
}

test(
  "an error event before turn/completed failed is kept as event detail",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("failed");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(run.streams, turnRequest()).result;
    await run.exited;
    assert.equal(result.outcome, "failed");
    assert.equal(result.detail, "model not found");
    assert.deepEqual(result.events, [
      { kind: "error", message: "model not found", willRetry: false }
    ]);
  }
);

test(
  "EOF before turn/completed is transport_closed, never a success",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("eof");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(run.streams, turnRequest()).result;
    await run.exited;
    assert.equal(result.outcome, "transport_closed");
    assert.equal(result.detail, "eof");
    assert.notEqual(result.outcome, "completed");
  }
);

test(
  "interrupt() sends turn/interrupt with the thread and turn ids, and the turn ends interrupted",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("interrupt");
    t.after(cleanupRun(run));
    const handle = startCodexTurn(run.streams, turnRequest());
    const startedTurnId = await handle.started;
    const sent = await handle.interrupt();
    const result = await handle.result;
    const log = await exitedLog(run);
    assert.equal(startedTurnId, FAKE_TURN_ID);
    assert.equal(sent, "sent");
    assert.deepEqual(paramsOf(log, "turn/interrupt"), {
      threadId: FAKE_THREAD_ID,
      turnId: FAKE_TURN_ID
    });
    assert.equal(result.outcome, "interrupted");
    assert.equal(result.usage, undefined);
    assert.equal(await handle.interrupt(), "not_running");
  }
);

test(
  "the usage of the last update maps to input, cached input and output",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("success");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(run.streams, turnRequest()).result;
    await run.exited;
    assert.deepEqual(result.usage, {
      total: { input: 1000, cachedInput: 400, output: 50 },
      last: { input: 600, cachedInput: 200, output: 30 }
    });
  }
);

test(
  "a turn with no usage update has usage undefined, not zero",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("interrupt");
    t.after(cleanupRun(run));
    const handle = startCodexTurn(run.streams, turnRequest());
    await handle.started;
    await handle.interrupt();
    const result = await handle.result;
    await run.exited;
    assert.equal(result.usage, undefined);
  }
);

test(
  "active_writer on thread/resume is its own outcome, never session_not_found",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("resume-active-writer");
    t.after(cleanupRun(run));
    const recorded: string[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        threadId: SEEDED_THREAD_ID,
        onThreadId: async (threadId) => {
          recorded.push(threadId);
        }
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "active_writer");
    assert.match(result.detail ?? "", /already has an active writer/);
    assert.deepEqual(recorded, []);
    assert.equal(
      log.some((message) => message.method === "turn/start"),
      false
    );
  }
);

test(
  "a turn/start error is turn_start_failed, after the thread id was recorded",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("turn-start-error");
    t.after(cleanupRun(run));
    const recorded: string[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onThreadId: async (threadId) => {
          recorded.push(threadId);
        }
      })
    ).result;
    await run.exited;
    assert.equal(result.outcome, "turn_start_failed");
    assert.equal(result.turnId, undefined);
    assert.deepEqual(recorded, [FAKE_THREAD_ID]);
  }
);
