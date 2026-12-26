/**
 * The bounded retry of a daemon that is briefly unreachable, as during a restart. The arm-time calls of the
 * listener and a governed wait before its first answer share this window. Time comes from an injected clock,
 * so a test never sleeps.
 */
/** A continuous outage that a call tolerates before it gives up with its last answer. */
export const DAEMON_WINDOW_MS = 60_000;
/** The pause between two attempts of a call that found the daemon unreachable. */
export const DAEMON_RETRY_GAP_MS = 1_500;

export type RetryClock = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

/** The real clock. A test injects its own, so it never waits in real time. */
export const SYSTEM_CLOCK: RetryClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};

export type RetryPolicy = {
  /** The window in milliseconds, counted from the first attempt. Zero makes a single attempt. */
  windowMs: number;
  gapMs: number;
  clock: RetryClock;
};

/**
 * Makes an attempt, and makes another after each transient result while the window has not run out. The last
 * result is returned as it is, so the caller maps it to the status it always gave. A final result returns at once.
 */
export function retryWithin<T>(
  attempt: () => Promise<T>,
  isTransient: (result: T) => boolean,
  policy: RetryPolicy
): Promise<T> {
  return attemptFrom(attempt, isTransient, policy, policy.clock.now());
}

async function attemptFrom<T>(
  attempt: () => Promise<T>,
  isTransient: (result: T) => boolean,
  policy: RetryPolicy,
  startedAt: number
): Promise<T> {
  const result = await attempt();
  if (!isTransient(result)) return result;
  if (policy.clock.now() - startedAt >= policy.windowMs) return result;
  await policy.clock.sleep(policy.gapMs);
  return attemptFrom(attempt, isTransient, policy, startedAt);
}
