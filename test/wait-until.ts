import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

/** The limits of one wait: how long it may take, how often it looks, and what to say when it does not hold. */
export type WaitOptions = {
  timeoutMs?: number;
  intervalMs?: number;
  describe?: () => string;
};

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_INTERVAL_MS = 25;

/**
 * Waits until `check` holds, looking again every interval, and fails when the time limit passes first.
 * It waits for a condition, never for a fixed time. It is the only test file that may loop or use a timer.
 */
export async function waitUntil(
  check: () => boolean | Promise<boolean>,
  options: WaitOptions = {}
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const describe = options.describe ?? (() => "the condition");
  const deadline = AbortSignal.timeout(timeoutMs);
  while (!(await check())) {
    assert.ok(
      !deadline.aborted,
      `${describe()} did not hold within ${timeoutMs} ms`
    );
    await delay(intervalMs);
  }
}
