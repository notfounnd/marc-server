import assert from "node:assert/strict";
import test from "node:test";
import {
  HOST_IDLE_GRACE_MS,
  NO_HOST_USE,
  idleSinceOf,
  isInUse,
  nextPhase,
  shouldStopHost,
  type HostEvent,
  type HostPhase,
  type HostTransition,
  type HostUse
} from "../src/core/codex-host-policy.js";

const CONSUMERS: readonly (keyof HostUse)[] = [
  "connections",
  "activeTurns",
  "queuedEntries",
  "pendingApprovals",
  "pendingReservations"
];

const IN_USE_CASES = CONSUMERS.map((consumer) => ({
  consumer,
  use: { ...NO_HOST_USE, [consumer]: 1 }
}));

for (const row of IN_USE_CASES) {
  test(`a host with ${row.consumer} in use counts as in use`, () => {
    assert.equal(isInUse(row.use), true);
  });
}

test("a host with nothing attached is not in use", () => {
  assert.equal(isInUse(NO_HOST_USE), false);
});

test("the idle instant is kept across checks, so the grace period counts from the first one", () => {
  const first = idleSinceOf(undefined, NO_HOST_USE, 1_000);
  const second = idleSinceOf(first, NO_HOST_USE, 9_000);
  assert.deepEqual([first, second], [1_000, 1_000]);
});

test("a host in use has no idle instant, so a new consumer restarts the grace period", () => {
  const busy = { ...NO_HOST_USE, queuedEntries: 1 };
  assert.equal(idleSinceOf(1_000, busy, 2_000), undefined);
});

const STOP_CASES = [
  {
    name: "an idle host past its grace period stops",
    use: NO_HOST_USE,
    idleSince: 0,
    now: HOST_IDLE_GRACE_MS,
    expected: true
  },
  {
    name: "an idle host inside its grace period keeps running",
    use: NO_HOST_USE,
    idleSince: 0,
    now: HOST_IDLE_GRACE_MS - 1,
    expected: false
  },
  {
    name: "a host without an idle instant keeps running",
    use: NO_HOST_USE,
    idleSince: undefined,
    now: HOST_IDLE_GRACE_MS * 10,
    expected: false
  }
];

const IN_USE_STOP_CASES = IN_USE_CASES.map((row) => ({
  name: `a host with ${row.consumer} in use never stops for its time limit`,
  use: row.use,
  idleSince: 0,
  now: HOST_IDLE_GRACE_MS * 10,
  expected: false
}));

for (const row of [...STOP_CASES, ...IN_USE_STOP_CASES]) {
  test(row.name, () => {
    const stop = shouldStopHost({
      use: row.use,
      idleSince: row.idleSince,
      now: row.now,
      graceMs: HOST_IDLE_GRACE_MS
    });
    assert.equal(stop, row.expected);
  });
}

const MOVED = (phase: HostPhase): HostTransition => ({
  status: "moved",
  phase
});
const REFUSED = (phase: HostPhase): HostTransition => ({
  status: "refused",
  phase
});

const TRANSITION_CASES: readonly {
  from: HostPhase;
  event: HostEvent;
  expected: HostTransition;
}[] = [
  { from: "absent", event: "start", expected: MOVED("starting") },
  { from: "starting", event: "ready", expected: MOVED("ready") },
  { from: "starting", event: "exited", expected: MOVED("absent") },
  { from: "ready", event: "exited", expected: MOVED("absent") },
  { from: "ready", event: "stop", expected: MOVED("stopping") },
  { from: "stopping", event: "stopped", expected: MOVED("absent") },
  { from: "stopping", event: "exited", expected: MOVED("absent") },
  { from: "absent", event: "ready", expected: REFUSED("absent") },
  { from: "ready", event: "start", expected: REFUSED("ready") },
  { from: "absent", event: "stop", expected: REFUSED("absent") }
];

for (const row of TRANSITION_CASES) {
  test(`the host moves from ${row.from} on ${row.event} as the table says`, () => {
    assert.deepEqual(nextPhase(row.from, row.event), row.expected);
  });
}
