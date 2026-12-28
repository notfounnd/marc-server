import type { ChildProcess } from "node:child_process";

/**
 * The fake clock: the instant, the timers scheduled on it, and the processes launched. onLaunch runs just
 * before each launch, so a test can change the state the turn's next step reads.
 */
export type Clock = {
  ms: number;
  timers: ScheduledTimer[];
  launches: number;
  children: ChildProcess[];
  onLaunch?: () => void;
};

export type ScheduledTimer = { at: number; fire: () => void; cleared: boolean };

/** Moves the fake clock forward, firing every timer that comes due on the way, in order. */
export function advance(clock: Clock, ms: number): void {
  const target = clock.ms + ms;
  for (
    let due = nextDue(clock, target);
    due !== undefined;
    due = nextDue(clock, target)
  ) {
    clock.timers = clock.timers.filter((timer) => timer !== due);
    clock.ms = due.at;
    due.fire();
  }
  clock.ms = target;
}

function nextDue(clock: Clock, target: number): ScheduledTimer | undefined {
  return clock.timers
    .filter((timer) => !timer.cleared && timer.at <= target)
    .sort((left, right) => left.at - right.at)[0];
}
