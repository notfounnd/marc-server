import assert from "node:assert/strict";
import test from "node:test";
import { codexFailureReason } from "../src/core/codex-adapter.js";
import type { AppServerAdapter } from "../src/core/codex-adapter.js";
import type {
  CodexTurnResult,
  CodexUsage,
  TokenTotals
} from "../src/daemon/codex-app-server-types.js";
import { turnResultOf } from "../src/daemon/codex-turn-result.js";
import type { ActiveRun } from "../src/daemon/supervision-turn-helpers.js";
import type { LaunchPlan } from "../src/daemon/supervision-turn-steps.js";

/** The thread's running total as the App Server reports it: a long session, far from the turn's own cost. */
const RUNNING: TokenTotals = {
  input: 4_500_000,
  cachedInput: 4_000_000,
  output: 11_400
};
const USAGE: CodexUsage = {
  total: RUNNING,
  last: { input: 100, cachedInput: 100, output: 20 }
};
const ADAPTER = {
  failureReason: codexFailureReason
} as unknown as AppServerAdapter;
const ACTIVE = { timedOut: false } as unknown as ActiveRun;

function resultOf(
  turnId: string | undefined,
  outcome: CodexTurnResult["outcome"]
): CodexTurnResult {
  return {
    outcome,
    threadId: "thread-1",
    turnId,
    detail: undefined,
    record: undefined,
    usage: USAGE,
    startUsage: undefined,
    events: []
  };
}

function planOf(mode: "new" | "resume", lastTokenTotal?: TokenTotals) {
  return { mode, lastTokenTotal } as unknown as LaunchPlan;
}

test("a turn refused before it started carries no tokens, even with a thread total on hand", () => {
  for (const plan of [planOf("new"), planOf("resume", RUNNING)]) {
    const { outcome } = turnResultOf(
      resultOf(undefined, "required_mcp_failed"),
      ACTIVE,
      plan,
      ADAPTER
    );
    assert.equal(outcome.failure, "codex_required_mcp_failed");
    assert.equal(outcome.tokens, undefined);
  }
});

test("a turn that ran shows only its own delta from the baseline", () => {
  const baseline: TokenTotals = {
    input: 4_499_900,
    cachedInput: 3_999_900,
    output: 11_380
  };
  const { outcome } = turnResultOf(
    resultOf("turn-1", "completed"),
    ACTIVE,
    planOf("resume", baseline),
    ADAPTER
  );
  assert.deepEqual(outcome.tokens, {
    input: 100,
    cachedInput: 100,
    output: 20
  });
});

test("a resumed turn's baseline is the total seen before its turn/start, not the older recorded total", () => {
  // The daemon recorded an older total (200) than the thread had when this turn started (1000): the TUI spent 800 between.
  const recorded: TokenTotals = { input: 200, cachedInput: 100, output: 10 };
  const beforeStart: CodexUsage = {
    total: { input: 1_000, cachedInput: 400, output: 50 },
    last: { input: 0, cachedInput: 0, output: 0 }
  };
  const finished: CodexUsage = {
    total: { input: 1_400, cachedInput: 500, output: 90 },
    last: { input: 400, cachedInput: 100, output: 40 }
  };
  const result: CodexTurnResult = {
    ...resultOf("turn-1", "completed"),
    usage: finished,
    startUsage: beforeStart
  };
  const { outcome } = turnResultOf(
    result,
    ACTIVE,
    planOf("resume", recorded),
    ADAPTER
  );
  assert.deepEqual(outcome.tokens, {
    input: 400,
    cachedInput: 100,
    output: 40
  });
});

test("a resumed turn with no total before its start falls back to the recorded total", () => {
  const recorded: TokenTotals = {
    input: 4_499_900,
    cachedInput: 3_999_900,
    output: 11_380
  };
  const { outcome } = turnResultOf(
    resultOf("turn-1", "completed"),
    ACTIVE,
    planOf("resume", recorded),
    ADAPTER
  );
  assert.deepEqual(outcome.tokens, {
    input: 100,
    cachedInput: 100,
    output: 20
  });
});

test("a resumed turn with no baseline shows no tokens, never the running total", () => {
  const { outcome } = turnResultOf(
    resultOf("turn-1", "completed"),
    ACTIVE,
    planOf("resume", undefined),
    ADAPTER
  );
  assert.equal(outcome.tokens, undefined);
});
