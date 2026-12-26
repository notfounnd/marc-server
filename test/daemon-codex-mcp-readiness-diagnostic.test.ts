import assert from "node:assert/strict";
import { test } from "node:test";
import { failureOf } from "../src/daemon/codex-app-server-failure.js";
import {
  ReadinessRefusal,
  STARTUP_METHOD,
  awaitMarcReady,
  createReadinessWatch
} from "../src/daemon/codex-mcp-readiness.js";
import { MARC_MCP_SERVER_NAME } from "../src/core/supervision-permissions.js";

const THREAD = "thread-1";

/** Runs the gate with one list answer and one startup notification, and returns the refusal it throws. */
async function refusalOf(
  list: unknown,
  status: string,
  error: string | undefined,
  failureReason?: string
): Promise<ReadinessRefusal> {
  const watch = createReadinessWatch();
  const since = watch.mark();
  watch.observe(STARTUP_METHOD, {
    threadId: THREAD,
    name: MARC_MCP_SERVER_NAME,
    status,
    error,
    failureReason
  });
  const caught = await awaitMarcReady({
    request: async () => list,
    watch,
    threadId: THREAD,
    since,
    deadlineAt: Date.now() + 1000,
    now: () => Date.now(),
    pollMs: 1
  }).then(
    () => undefined,
    (error: unknown) => error
  );
  assert.ok(caught instanceof ReadinessRefusal);
  return caught;
}

const CATALOG_ERROR = [
  {
    name: MARC_MCP_SERVER_NAME,
    runtimeStatus: "connected",
    toolsError: "tools/list timed out"
  }
];

test("a refused startup keeps the sanitized error of its notification, and its message is unchanged", async () => {
  const refusal = await refusalOf([], "failed", "spawn failed\nexit 1");
  assert.equal(refusal.message, "mcp-marc startup is failed");
  assert.equal(refusal.outcome, "required_mcp_failed");
  assert.equal(refusal.diagnostic, "spawn failed exit 1");
});

test("a startup notification's error and failureReason are kept together, joined", async () => {
  const refusal = await refusalOf([], "failed", "spawn failed", "exit 1");
  assert.equal(refusal.message, "mcp-marc startup is failed");
  assert.equal(refusal.diagnostic, "spawn failed; exit 1");
});

test("a startup failureReason alone is kept as the diagnostic", async () => {
  const refusal = await refusalOf([], "failed", undefined, "exit 1");
  assert.equal(refusal.message, "mcp-marc startup is failed");
  assert.equal(refusal.diagnostic, "exit 1");
});

test("a refused tool catalog keeps its toolsError, and its message is unchanged", async () => {
  const refusal = await refusalOf(CATALOG_ERROR, "starting", undefined);
  assert.equal(refusal.message, "mcp-marc tool catalog is unavailable");
  assert.equal(refusal.diagnostic, "tools/list timed out");
});

test("when both reads refuse, the diagnostic keeps the text of each, and the message is the list's", async () => {
  const refusal = await refusalOf(CATALOG_ERROR, "failed", "spawn failed");
  assert.equal(refusal.message, "mcp-marc tool catalog is unavailable");
  assert.equal(refusal.diagnostic, "tools/list timed out; spawn failed");
});

test("a refusal without any text has no diagnostic", async () => {
  const refusal = await refusalOf([], "failed", undefined);
  assert.equal(refusal.message, "mcp-marc startup is failed");
  assert.equal(refusal.diagnostic, undefined);
});

test("the failure of a refused gate keeps the fixed record for the card and carries the diagnostic beside it", async () => {
  const refusal = await refusalOf([], "failed", "spawn failed");
  const failure = failureOf(refusal, "ready");
  assert.equal(failure.outcome, "required_mcp_failed");
  assert.equal(failure.record, "mcp-marc startup is failed");
  assert.equal(failure.diagnostic, "spawn failed");
});
