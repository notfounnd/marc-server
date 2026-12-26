import type { RetryClock } from "../src/core/daemon-retry.js";

/** A clock the test moves: a sleep advances the time at once and is recorded, so no test waits in real time. */
export type FakeRetryClock = RetryClock & { sleeps: number[] };

export function fakeRetryClock(): FakeRetryClock {
  let time = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
    }
  };
}

/** A reading clock that moves forward by the step on each reading, for code that reads the time once per failure. */
export function steppingClock(step: number): () => number {
  let time = 0;
  return () => {
    time += step;
    return time;
  };
}
