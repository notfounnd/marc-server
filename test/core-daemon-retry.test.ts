import assert from "node:assert/strict";
import test from "node:test";
import {
  DAEMON_RETRY_GAP_MS,
  DAEMON_WINDOW_MS,
  retryWithin,
  type RetryPolicy
} from "../src/core/daemon-retry.js";
import { fakeRetryClock } from "./fake-retry-clock.js";

type Result = "ok" | "unreachable" | "final";

/** Each attempt takes the next scripted result, and the last one repeats. The attempts are counted. */
function attemptsOf(results: readonly Result[]) {
  let calls = 0;
  return {
    attempt: async (): Promise<Result> => {
      const result = results[Math.min(calls, results.length - 1)];
      calls += 1;
      return result;
    },
    calls: () => calls
  };
}

const isTransient = (result: Result): boolean => result === "unreachable";

function policyOf(windowMs: number, clock = fakeRetryClock()): RetryPolicy {
  return { windowMs, gapMs: 1_000, clock };
}

test("the shared window is 60 seconds and the retry gap is 1.5 seconds", () => {
  assert.deepEqual([DAEMON_WINDOW_MS, DAEMON_RETRY_GAP_MS], [60_000, 1_500]);
});

test("an attempt that succeeds at once makes no retry and no pause", async () => {
  const clock = fakeRetryClock();
  const script = attemptsOf(["ok"]);
  const result = await retryWithin(
    script.attempt,
    isTransient,
    policyOf(3_000, clock)
  );
  assert.deepEqual([result, script.calls(), clock.sleeps], ["ok", 1, []]);
});

test("a transient result is retried after the gap, and the first success ends the retry", async () => {
  const clock = fakeRetryClock();
  const script = attemptsOf(["unreachable", "unreachable", "ok"]);
  const result = await retryWithin(
    script.attempt,
    isTransient,
    policyOf(10_000, clock)
  );
  assert.deepEqual(
    [result, script.calls(), clock.sleeps],
    ["ok", 3, [1_000, 1_000]]
  );
});

test("an outage that lasts the whole window ends with the last transient result", async () => {
  const clock = fakeRetryClock();
  const script = attemptsOf(["unreachable"]);
  const result = await retryWithin(
    script.attempt,
    isTransient,
    policyOf(3_000, clock)
  );
  // The attempts are at 0, 1 s, 2 s and 3 s. The window ends at 3 s, after the fourth attempt.
  assert.deepEqual(
    [result, script.calls(), clock.sleeps],
    ["unreachable", 4, [1_000, 1_000, 1_000]]
  );
});

test("a final result is returned at once, however long the window", async () => {
  const clock = fakeRetryClock();
  const script = attemptsOf(["final"]);
  const result = await retryWithin(
    script.attempt,
    isTransient,
    policyOf(60_000, clock)
  );
  assert.deepEqual([result, script.calls(), clock.sleeps], ["final", 1, []]);
});

test("a zero window makes a single attempt, even for a transient result", async () => {
  const clock = fakeRetryClock();
  const script = attemptsOf(["unreachable"]);
  const result = await retryWithin(
    script.attempt,
    isTransient,
    policyOf(0, clock)
  );
  assert.deepEqual(
    [result, script.calls(), clock.sleeps],
    ["unreachable", 1, []]
  );
});
