import assert from "node:assert/strict";
import { test } from "node:test";
import { startCodexTurn } from "../src/daemon/codex-app-server-turn.js";
import {
  cleanupRun,
  exitedLog,
  FAKE_THREAD_ID,
  spawnFakeAppServer,
  turnRequest
} from "./daemon-codex-app-server-fixtures.js";

const TIMEOUT_MS = 15_000;

test(
  "a resumed turn reports the total seen between its resume and its turn/start, and its own total after",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("resumed-usage");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(
      run.streams,
      turnRequest({ threadId: FAKE_THREAD_ID })
    ).result;
    await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.deepEqual(result.startUsage?.total, {
      input: 1000,
      cachedInput: 400,
      output: 50
    });
    assert.deepEqual(result.usage?.total, {
      input: 1400,
      cachedInput: 500,
      output: 90
    });
  }
);
