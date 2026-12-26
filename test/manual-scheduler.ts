import { waitUntil } from "./wait-until.js";

/** A timer that the test fires by hand: nothing in real time fires it. */
export type ManualTimer = {
  delayMs: number;
  callback: () => void;
  cancelled: boolean;
};

/** The timers a wait arms through its port, under the test's control. Test-only. */
export class ManualTimers {
  timers: ManualTimer[] = [];

  setTimer(callback: () => void, delayMs: number): { cancel(): void } {
    const timer: ManualTimer = { delayMs, callback, cancelled: false };
    this.timers.push(timer);
    return {
      cancel: () => {
        timer.cancelled = true;
      }
    };
  }

  active(): ManualTimer[] {
    return this.timers.filter((timer) => !timer.cancelled);
  }

  /** Fires the active timers with this delay, in the order they were armed. Returns how many fired. */
  fire(delayMs: number): number {
    const due = this.active().filter((timer) => timer.delayMs === delayMs);
    due.forEach((timer) => {
      timer.cancelled = true;
      timer.callback();
    });
    return due.length;
  }
}

/**
 * Runs a wait whose poll is a manual timer. Each check fires the poll the wait has armed, so the wait advances one
 * poll at a time, and the check ends when the wait settles. The timeout is never fired here: a test that expects
 * a timeout fires it itself.
 */
export async function drivenBy<T>(
  run: Promise<T>,
  timers: ManualTimers,
  pollMs: number
): Promise<T> {
  let finished = false;
  run.then(
    () => {
      finished = true;
    },
    () => {
      finished = true;
    }
  );
  await waitUntil(
    () => {
      timers.fire(pollMs);
      return finished;
    },
    { timeoutMs: 10_000, intervalMs: 1 }
  );
  return run;
}
