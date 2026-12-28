import assert from "node:assert/strict";
import test from "node:test";
import type {
  ChainReading,
  NearestClaude
} from "../src/core/client-ancestor.js";
import {
  createClientOrigin,
  stepOrigin,
  type OriginState
} from "../src/mcp/client-origin.js";

/**
 * The origin of one MCP process, read again by each sensitive use. A captured origin is latched to its first Claude:
 * another Claude, or none in a readable tree, is lost for good. An undecidable reading refuses only its own use.
 */
const PID = 300;
const CAPTURED: OriginState = { state: "captured", pid: 100, start: "500" };
const PENDING: OriginState = { state: "pending" };
const UNAVAILABLE: OriginState = {
  state: "unavailable",
  reason: "command_failed"
};
const LOST: OriginState = { state: "lost" };

const FOUND_100: NearestClaude = {
  status: "found",
  pid: 100,
  start: { kind: "epoch", ms: 500 }
};
const FOUND_100_OTHER_START: NearestClaude = {
  status: "found",
  pid: 100,
  start: { kind: "epoch", ms: 501 }
};
const FOUND_200: NearestClaude = {
  status: "found",
  pid: 200,
  start: { kind: "epoch", ms: 600 }
};
const NONE: NearestClaude = { status: "none", reason: "chain_end" };
const UNDECIDED: NearestClaude = {
  status: "undecidable",
  reason: "link_unreadable"
};
/** The state a pending origin takes after an undecidable read: the reason is kept, and the next use tries again. */
const UNAVAILABLE_AFTER_UNDECIDED: OriginState = {
  state: "unavailable",
  reason: "link_unreadable"
};

type StepRow = {
  name: string;
  state: OriginState;
  nearest: NearestClaude;
  nextState: OriginState;
  wireState: string;
};

const STEP_ROWS: StepRow[] = [
  {
    name: "a pending origin captures the first Claude it reads",
    state: PENDING,
    nearest: FOUND_100,
    nextState: CAPTURED,
    wireState: "captured"
  },
  {
    name: "an unavailable origin captures the Claude of a later read",
    state: UNAVAILABLE,
    nearest: FOUND_100,
    nextState: CAPTURED,
    wireState: "captured"
  },
  {
    name: "a captured origin read again names the same process: valid",
    state: CAPTURED,
    nearest: FOUND_100,
    nextState: CAPTURED,
    wireState: "captured"
  },
  {
    name: "a pid reused with an equal start is the same process as far as the start can tell: valid",
    state: CAPTURED,
    nearest: FOUND_100,
    nextState: CAPTURED,
    wireState: "captured"
  },
  {
    name: "a pid reused with another start is another Claude: lost",
    state: CAPTURED,
    nearest: FOUND_100_OTHER_START,
    nextState: LOST,
    wireState: "lost"
  },
  {
    name: "another Claude above the MCP process is lost",
    state: CAPTURED,
    nearest: FOUND_200,
    nextState: LOST,
    wireState: "lost"
  },
  {
    name: "no Claude in a readable tree is lost, once captured",
    state: CAPTURED,
    nearest: NONE,
    nextState: LOST,
    wireState: "lost"
  },
  {
    name: "no Claude in a readable tree is lost, before any capture",
    state: PENDING,
    nearest: NONE,
    nextState: LOST,
    wireState: "lost"
  },
  {
    name: "a lost origin stays lost when the Claude comes back",
    state: LOST,
    nearest: FOUND_100,
    nextState: LOST,
    wireState: "lost"
  },
  {
    name: "an undecidable read of a captured origin refuses only that use and never latches",
    state: CAPTURED,
    nearest: UNDECIDED,
    nextState: CAPTURED,
    wireState: "unavailable"
  },
  {
    name: "an undecidable read before any capture leaves the origin to be captured later",
    state: PENDING,
    nearest: UNDECIDED,
    nextState: UNAVAILABLE_AFTER_UNDECIDED,
    wireState: "unavailable"
  }
];

for (const row of STEP_ROWS) {
  test(`mcp origin step: ${row.name}`, () => {
    const step = stepOrigin(row.state, row.nearest);
    assert.deepEqual(step.state, row.nextState);
    assert.equal(step.wire.state, row.wireState);
  });
}

/** Each call of the chain port answers the next reading; the last reading repeats. */
function readsOf(
  readings: ChainReading[]
): (pid: number) => Promise<ChainReading> {
  let index = 0;
  return async () => {
    const reading = readings[Math.min(index, readings.length - 1)];
    index += 1;
    return reading;
  };
}

/** The MCP process under Claude 100, which starts at 500 ms, and under no Claude at all: its parent is 0. */
const UNDER_CLAUDE: ChainReading = {
  status: "available",
  end: "root",
  links: [
    { pid: PID, ppid: 100, start: { kind: "epoch", ms: 900 }, kind: "other" },
    { pid: 100, ppid: 1, start: { kind: "epoch", ms: 500 }, kind: "claude" }
  ]
};
const UNDER_NO_CLAUDE: ChainReading = {
  status: "available",
  end: "root",
  links: [
    { pid: PID, ppid: 0, start: { kind: "epoch", ms: 900 }, kind: "other" }
  ]
};

test("mcp origin: a proven loss latches, and the next uses send lost", async () => {
  const origin = createClientOrigin({
    pid: PID,
    chain: readsOf([UNDER_CLAUDE, UNDER_NO_CLAUDE, UNDER_CLAUDE]),
    ordering: "start_strict",
    levels: 8
  });
  assert.deepEqual(await origin.use(), {
    state: "captured",
    pid: 100,
    start: "500"
  });
  assert.deepEqual(await origin.use(), { state: "lost" });
  assert.deepEqual(await origin.use(), { state: "lost" });
});

test("mcp origin: an unreadable read does not latch, and a later proven loss does", async () => {
  const unreadable: ChainReading = {
    status: "unavailable",
    reason: "command_failed"
  };
  const origin = createClientOrigin({
    pid: PID,
    chain: readsOf([UNDER_CLAUDE, unreadable, UNDER_CLAUDE, UNDER_NO_CLAUDE]),
    ordering: "start_strict",
    levels: 8
  });
  assert.deepEqual(await origin.use(), {
    state: "captured",
    pid: 100,
    start: "500"
  });
  assert.equal((await origin.use()).state, "unavailable");
  assert.deepEqual(await origin.use(), {
    state: "captured",
    pid: 100,
    start: "500"
  });
  assert.deepEqual(await origin.use(), { state: "lost" });
});

test("mcp origin: a port that throws reads as unavailable and does not latch", async () => {
  const origin = createClientOrigin({
    pid: PID,
    chain: async () => {
      throw new Error("chain port failed");
    },
    ordering: "reparented",
    levels: 8
  });
  origin.capture();
  assert.equal((await origin.use()).state, "unavailable");
});

test("mcp origin: uses run one after another, so a later reading never lands before an earlier one", async () => {
  const order: number[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow = async (): Promise<ChainReading> => {
    await gate;
    order.push(1);
    return UNDER_CLAUDE;
  };
  const fast = async (): Promise<ChainReading> => {
    order.push(2);
    return UNDER_CLAUDE;
  };
  const readers = [slow, fast];
  let index = 0;
  const origin = createClientOrigin({
    pid: PID,
    chain: () => {
      const reader = readers[Math.min(index, readers.length - 1)];
      index += 1;
      return reader();
    },
    ordering: "start_strict",
    levels: 8
  });
  const first = origin.use();
  const second = origin.use();
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, [1, 2]);
});

test("mcp origin: a single Claude reading captures the origin", async () => {
  const origin = createClientOrigin({
    pid: PID,
    chain: readsOf([UNDER_CLAUDE]),
    ordering: "start_strict",
    levels: 8
  });
  assert.deepEqual(await origin.use(), {
    state: "captured",
    pid: 100,
    start: "500"
  });
});

test("mcp origin: capture returns at once, while its chain read has not ended", () => {
  const origin = createClientOrigin({
    pid: PID,
    chain: () => new Promise<ChainReading>(() => undefined),
    ordering: "reparented",
    levels: 8
  });
  assert.equal(origin.capture(), undefined);
});
