import assert from "node:assert/strict";
import test from "node:test";
import { createAppServerClient } from "../src/daemon/codex-app-server-client.js";
import {
  awaitMarcReady,
  createReadinessWatch,
  MCP_READY_WAIT_MS,
  ReadinessRefusal,
  type ReadinessInput
} from "../src/daemon/codex-mcp-readiness.js";
import {
  cleanupRun,
  FAKE_THREAD_ID,
  spawnFakeAppServer,
  type FakeRun
} from "./daemon-codex-app-server-fixtures.js";

const LIST = "mcpServerStatus/list";
const MINUTE_MS = 60_000;
/** Fake time that each reading of the clock moves forward, so a minute is twelve readings. */
const STEP_MS = 5_000;
/** The list reads that answer starting before the server connects: two minutes of fake time. */
const STARTING_READS = 24;
/** More starting reads than any window of the tests can reach. */
const NEVER_CONNECTS = 1_000;

/** A fake App Server whose mARC server answers starting for the given list reads, then connected. */
function startingFor(reads: number): FakeRun {
  process.env.FAKE_MCP_STARTING_READS = String(reads);
  try {
    return spawnFakeAppServer("success", "slow");
  } finally {
    delete process.env.FAKE_MCP_STARTING_READS;
  }
}

/** The readiness gate over the fake's real JSON-RPC client, with a clock that moves one step per reading. */
function gateOn(run: FakeRun, deadlineAt: number) {
  const client = createAppServerClient({
    input: run.streams.input,
    output: run.streams.output,
    onNotification: () => undefined,
    onServerRequest: async () => undefined
  });
  let at = 0;
  const requested: string[] = [];
  const input: ReadinessInput = {
    request: async (method, params) => {
      requested.push(method);
      return client.request(method, params);
    },
    watch: createReadinessWatch(),
    threadId: FAKE_THREAD_ID,
    since: 0,
    deadlineAt,
    now: () => {
      const current = at;
      at += STEP_MS;
      return current;
    },
    pollMs: 1
  };
  return {
    input,
    lists: () => requested.filter((method) => method === LIST).length,
    close: () => client.close()
  };
}

test("the starting window of mcp-marc is three minutes", () => {
  assert.equal(MCP_READY_WAIT_MS, 3 * MINUTE_MS);
});

test("a server still starting for two minutes releases the turn once it connects", async (t) => {
  const run = startingFor(STARTING_READS);
  const gate = gateOn(run, 10 * MINUTE_MS);
  t.after(async () => {
    gate.close();
    await cleanupRun(run)();
  });
  await awaitMarcReady(gate.input);
  assert.equal(gate.lists(), STARTING_READS + 1);
});

test("the starting wait still ends at the turn's deadline, with the fixed refusal", async (t) => {
  const run = startingFor(NEVER_CONNECTS);
  const gate = gateOn(run, 90_000);
  t.after(async () => {
    gate.close();
    await cleanupRun(run)();
  });
  await assert.rejects(awaitMarcReady(gate.input), (error: unknown) => {
    assert.ok(error instanceof ReadinessRefusal);
    assert.equal(error.outcome, "required_mcp_failed");
    assert.equal(
      error.message,
      "mcp-marc did not become ready before the wait ended"
    );
    return true;
  });
});
