/**
 * The idle sweep of the Codex hosts. It reads each ready host's consumers from the usage ledger, and stops a host only
 * when it has had nothing in use for the grace period. The clock and the timers are injected, so the sweep is a set of
 * steps the tests drive.
 */
import type { HostUse } from "../core/codex-host-policy.js";
import { idleSinceOf, shouldStopHost } from "../core/codex-host-policy.js";
import type { HostEntry } from "./codex-host-entry.js";

export type SweepDeps = {
  entries: () => Iterable<HostEntry>;
  usageOf: (workspaceKey: string, endpoint: string) => Promise<HostUse>;
  stop: (entry: HostEntry) => Promise<void>;
  now: () => number;
  setTimer: (fire: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  graceMs: number;
  sweepMs: number;
};

export type Sweeper = {
  /** Arms the periodic sweep, when a host is ready and no sweep is armed. */
  arm(): void;
  /** Stops each ready host that has nothing in use past its grace period. */
  sweep(): Promise<void>;
  /** Disarms the periodic sweep, when the registry shuts down. */
  cancel(): void;
};

export function createSweeper(deps: SweepDeps): Sweeper {
  let timer: unknown;

  function ready(): HostEntry[] {
    return [...deps.entries()].filter((entry) => entry.phase === "ready");
  }

  async function sweep(): Promise<void> {
    const now = deps.now();
    await Promise.all(ready().map((entry) => sweepEntry(entry, now)));
  }

  async function sweepEntry(entry: HostEntry, now: number): Promise<void> {
    const use = await deps.usageOf(entry.key, entry.endpoint);
    entry.idleSince = idleSinceOf(entry.idleSince, use, now);
    const due = shouldStopHost({
      use,
      idleSince: entry.idleSince,
      now,
      graceMs: deps.graceMs
    });
    if (due) await deps.stop(entry);
  }

  function arm(): void {
    if (timer !== undefined) return;
    if (ready().length === 0) return;
    timer = deps.setTimer(() => {
      timer = undefined;
      void sweep().then(arm, arm);
    }, deps.sweepMs);
  }

  function cancel(): void {
    deps.clearTimer(timer);
    timer = undefined;
  }

  return { arm, sweep, cancel };
}
