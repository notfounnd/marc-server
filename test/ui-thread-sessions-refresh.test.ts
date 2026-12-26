import assert from "node:assert/strict";
import test from "node:test";
import {
  SESSIONS_REFRESH_MS,
  sessionsEffectOf,
  startOpenRefresh,
  type RefreshClock,
  type ThreadSessionsState
} from "../src/ui/use-thread-sessions.js";
import { readyState, viewOf } from "./ui-thread-sessions-fixtures.js";

/** A fake clock: intervals run only when the test advances it, one run per refresh step. No real time passes. */
function fakeClock() {
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  const clock: RefreshClock = {
    setInterval(run, ms) {
      timers.push({ run, ms, cleared: false });
      return timers.length - 1;
    },
    clearInterval(handle) {
      (timers[handle as number] as { cleared: boolean }).cleared = true;
    }
  };
  return {
    clock,
    intervals: () => timers.map((timer) => timer.ms),
    active: () => timers.filter((timer) => !timer.cleared).length,
    advance(ms: number) {
      for (let step = 0; step < ms / SESSIONS_REFRESH_MS; step += 1) {
        for (const timer of timers.filter((entry) => !entry.cleared))
          timer.run();
      }
    }
  };
}

/** A load that answers the given states in order, and counts its calls. */
function scriptedLoad(states: ThreadSessionsState[]) {
  const calls = { count: 0, pending: [] as Promise<ThreadSessionsState>[] };
  return {
    calls,
    load: () => {
      const next = states[Math.min(calls.count, states.length - 1)];
      calls.count += 1;
      const answer = Promise.resolve(next as ThreadSessionsState);
      calls.pending.push(answer);
      return answer;
    }
  };
}

test("the refresh interval is five seconds, and the open menu uses that interval", () => {
  assert.equal(SESSIONS_REFRESH_MS, 5_000);
  const timer = fakeClock();
  const stop = startOpenRefresh({
    load: async () => readyState(viewOf({})),
    apply: () => undefined,
    clock: timer.clock
  });
  assert.deepEqual(timer.intervals(), [5_000]);
  stop();
});

test("an open menu loads at once, reads again on the interval, and shows the rearmed listening without reopening", async () => {
  const online = readyState(viewOf({}));
  const listening = readyState(viewOf({}));
  const applied: ThreadSessionsState[] = [];
  const timer = fakeClock();
  const script = scriptedLoad([online, listening]);
  const stop = startOpenRefresh({
    load: script.load,
    apply: (next) => applied.push(next),
    clock: timer.clock
  });
  await script.calls.pending[0];
  assert.equal(script.calls.count, 1);
  assert.equal(applied.at(-1), online);
  timer.advance(SESSIONS_REFRESH_MS);
  await script.calls.pending[1];
  assert.equal(script.calls.count, 2);
  assert.equal(applied.at(-1), listening);
  stop();
});

test("closing the menu stops the interval: no call and no timer remain after the stop", async () => {
  const timer = fakeClock();
  const script = scriptedLoad([readyState(viewOf({}))]);
  const stop = startOpenRefresh({
    load: script.load,
    apply: () => undefined,
    clock: timer.clock
  });
  await script.calls.pending[0];
  stop();
  timer.advance(3 * SESSIONS_REFRESH_MS);
  assert.equal(script.calls.count, 1);
  assert.equal(timer.active(), 0);
});

test("a closed menu makes no interval and no extra call: closing reads as none, and a closed selection loads once", () => {
  assert.equal(sessionsEffectOf(true, false), "refresh");
  assert.equal(sessionsEffectOf(false, true), "none");
  assert.equal(sessionsEffectOf(false, false), "load");
});

test("a response that arrives after the menu closed or the thread changed is not applied", async () => {
  let resolveLoad: (state: ThreadSessionsState) => void = () => undefined;
  let pendingLoad: Promise<ThreadSessionsState> | undefined;
  const load = () => {
    pendingLoad = new Promise<ThreadSessionsState>((resolve) => {
      resolveLoad = resolve;
    });
    return pendingLoad;
  };
  const applied: ThreadSessionsState[] = [];
  const timer = fakeClock();
  const stop = startOpenRefresh({
    load,
    apply: (next) => applied.push(next),
    clock: timer.clock
  });
  stop();
  resolveLoad(readyState(viewOf({})));
  // Awaiting the load itself lets its callbacks run first, so an apply after the stop would already be recorded.
  await pendingLoad;
  assert.deepEqual(applied, []);
});

test("an older response that finishes after a newer request does not overwrite the newer view", async () => {
  const resolvers: ((state: ThreadSessionsState) => void)[] = [];
  const pendingLoads: Promise<ThreadSessionsState>[] = [];
  const load = () => {
    const answer = new Promise<ThreadSessionsState>((resolve) => {
      resolvers.push(resolve);
    });
    pendingLoads.push(answer);
    return answer;
  };
  const applied: ThreadSessionsState[] = [];
  const timer = fakeClock();
  const stop = startOpenRefresh({
    load,
    apply: (next) => applied.push(next),
    clock: timer.clock
  });
  timer.advance(SESSIONS_REFRESH_MS);
  const newer = readyState(viewOf({}));
  resolvers[1](newer);
  await pendingLoads[1];
  resolvers[0](readyState(viewOf({})));
  await pendingLoads[0];
  assert.deepEqual(applied, [newer]);
  stop();
});
