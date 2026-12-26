import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import test from "node:test";
import {
  createGovernedPort,
  type GovernedConfig
} from "../src/cli-wait-governed.js";
import { productionDaemonFiles } from "../src/cli-open-discovery.js";
import {
  waitForMention,
  type WaitOptions,
  type WaitOutcome
} from "../src/core/thread-wait.js";
import { createWaitRuntimeDeps } from "../src/core/thread-wait-runtime.js";
import { daemonStatePath } from "../src/daemon/runtime-state-file.js";
import { cyclesCountersOf } from "../src/daemon/activation-activity.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  CLI_SESSION,
  CODEX,
  cursorOf,
  exhaustBudget,
  governedThread,
  mentionOf,
  recordOf,
  stateOf,
  waitUntil,
  type Governed
} from "./activation-daemon-fixtures.js";

import { ARCHITECT, send, TOKEN } from "./daemon-session-http-fixtures.js";
import { waitUntil as waitForCondition } from "./wait-until.js";

/** Awaits the wait's outcome before a deadline, so a wait that never settles fails here instead of hanging. */
async function settledWithin<T>(pending: Promise<T>): Promise<T> {
  let done = false;
  pending
    .finally(() => {
      done = true;
    })
    .catch(() => undefined);
  await waitForCondition(() => done, {
    timeoutMs: 20_000,
    intervalMs: 50,
    describe: () => "The wait's outcome"
  });
  return pending;
}

type Lane = "status" | "reservation";
type Fetch = typeof fetch;
type Step = {
  name: string;
  run: (
    input: Parameters<Fetch>[0],
    init: Parameters<Fetch>[1]
  ) => Promise<Response>;
};

const realFetch: Fetch = globalThis.fetch;

/** A request that reaches the real daemon unchanged. */
const PASS: Step = {
  name: "pass",
  run: (input, init) => realFetch(input, init)
};

/** A connection that never opens. */
const UNREACHABLE: Step = {
  name: "unreachable",
  run: () => Promise.reject(new TypeError("fetch failed"))
};

/** A refused token, answered by the transport without reaching the daemon. */
const UNAUTHORIZED: Step = {
  name: "unauthorized",
  run: () => Promise.resolve(new Response("", { status: 401 }))
};

/** The daemon grants the reservation, and the answer is lost on the way back: the client times out. */
const GRANT_LOST_TO_TIMEOUT: Step = {
  name: "grant-lost-timeout",
  run: async (input, init) => {
    await realFetch(input, init);
    throw new DOMException("The operation timed out.", "TimeoutError");
  }
};

/** The daemon grants the reservation, and the answer that arrives is a 503. */
const GRANT_LOST_TO_503: Step = {
  name: "grant-lost-503",
  run: async (input, init) => {
    await realFetch(input, init);
    return new Response("", { status: 503 });
  }
};

const LANES: ReadonlyArray<{ pattern: RegExp; lane: Lane }> = [
  { pattern: /\/activation\/reservations$/, lane: "reservation" }
];

/** The lane of a request: the reservation route, or else the status probe. */
function laneOf(url: string): Lane {
  return LANES.find((entry) => entry.pattern.test(url))?.lane ?? "status";
}

const WAIT_LIMITS = { timeoutMs: 20_000, intervalMs: 100 };
type Transport = {
  fetcher: Fetch;
  /** The steps of each lane, consumed in order by its requests. Past the end, a request passes. */
  lanes: Record<Lane, Step[]>;
  /** Every request in the order it was taken, as `lane:step`. */
  taken: string[];
  /** Holds each new request until `resume`, so a test changes the steps between two requests. */
  pause(): void;
  resume(): void;
  /**
   * Resolves once no request is in flight. A request that already took its step before `pause` may still reach the
   * daemon, so a test waits for it here before it changes the steps, and that request cannot consume the injected loss.
   */
  settled(): Promise<void>;
};

function transportOf(): Transport {
  const lanes: Record<Lane, Step[]> = { status: [], reservation: [] };
  const taken: string[] = [];
  let gate: Promise<void> = Promise.resolve();
  let open: (() => void) | undefined;
  let inFlight = 0;
  const fetcher: Fetch = async (input, init) => {
    await gate;
    inFlight += 1;
    try {
      const lane = laneOf(String(input));
      const step = lanes[lane].shift() ?? PASS;
      taken.push(`${lane}:${step.name}`);
      return await step.run(input, init);
    } finally {
      inFlight -= 1;
    }
  };
  return {
    fetcher,
    lanes,
    taken,
    pause: () => {
      gate = new Promise((resolve) => {
        open = resolve;
      });
    },
    resume: () => open?.(),
    settled: () =>
      waitUntil(
        async () => inFlight,
        (count) => count === 0,
        WAIT_LIMITS
      ).then(() => undefined)
  };
}

/** A governed manual wait against the real daemon, through the given transport. */
async function governedWait(
  g: Governed,
  since: string,
  fetcher: Fetch
): Promise<WaitOutcome> {
  const config: GovernedConfig = {
    workspaceRoot: g.root,
    workspaceId: g.info.id,
    threadId: g.threadId,
    mention: CODEX,
    holder: CLI_SESSION,
    runId: randomUUID(),
    dataDir: g.daemon.dataDir,
    daemonUrl: g.daemon.baseUrl,
    env: { MARC_TOKEN: TOKEN },
    fetcher
  };
  const options: WaitOptions = {
    afterMessageId: since,
    mention: CODEX,
    architects: [ARCHITECT, CODEX],
    maxChain: 3,
    timeoutMs: 30_000,
    pollMs: 50,
    signal: new AbortController().signal
  };
  const deps = await createWaitRuntimeDeps(g.info, g.threadId);
  return waitForMention(options, {
    ...deps,
    reservations: createGovernedPort(config)
  });
}

function reservationsOf(outcome: WaitOutcome) {
  return (
    outcome as {
      reservations?: Array<{ decision: string; cycle?: number }>;
    }
  ).reservations;
}

/** The cycles debited in the planning stage of the thread state, read the way the daemon reads them. */
function planningCyclesOf(state: ThreadFile): number {
  return cyclesCountersOf(state.activation?.stages.planning).cyclesUsed;
}

async function extendStage(g: Governed): Promise<void> {
  const extended = await send(g.daemon.baseUrl, "POST", `${g.base}/extend`, {
    expectedStage: "planning"
  });
  assert.equal(extended.status, 200);
}

/** The held state of the mention, observed through the thread state file: the wait has made contact. */
async function untilHeld(g: Governed, mention: string): Promise<void> {
  await waitUntil(
    async () => recordOf(await stateOf(g), mention),
    (record) => record?.status === "held",
    WAIT_LIMITS
  );
}

/** A thread with its budget spent and one mention held, and the wait running against it. */
async function heldWait(g: Governed, transport: Transport) {
  await exhaustBudget(g);
  const since = await cursorOf(g);
  const mention = await mentionOf(g);
  const wait = governedWait(g, since, transport.fetcher);
  await untilHeld(g, mention);
  return { mention, wait };
}

const GRANT_LOSSES: Array<{ name: string; step: Step }> = [
  { name: "a timeout", step: GRANT_LOST_TO_TIMEOUT },
  { name: "a 503", step: GRANT_LOST_TO_503 }
];

for (const loss of GRANT_LOSSES) {
  test(`held, then extended with the grant's answer lost to ${loss.name}: the same wait retries and exits 0 with one cycle`, async (t) => {
    const g = await governedThread(t);
    const transport = transportOf();
    const { mention, wait } = await heldWait(g, transport);

    transport.pause();
    await transport.settled();
    transport.lanes.reservation.push(loss.step);
    await extendStage(g);
    transport.resume();

    const outcome = await wait;
    assert.equal(outcome.status, "mention", transport.taken.join(", "));
    assert.deepEqual(
      reservationsOf(outcome)?.map((item) => [item.decision, item.cycle]),
      [["granted", 6]]
    );
    assert.deepEqual(
      transport.taken.filter(
        (entry) => entry === `reservation:${loss.step.name}`
      ),
      [`reservation:${loss.step.name}`]
    );
    const state = await stateOf(g);
    assert.equal(planningCyclesOf(state), 6);
    assert.equal(recordOf(state, mention)?.attempts, 0);
  });
}

test("held, then extended after a probe outage: the outage is retried and the wait exits 0 with one cycle", async (t) => {
  const g = await governedThread(t);
  const transport = transportOf();
  const { wait } = await heldWait(g, transport);

  transport.lanes.status.push(UNREACHABLE, UNREACHABLE, UNREACHABLE);
  await waitUntil(
    async () =>
      transport.taken.filter((entry) => entry === "status:unreachable").length,
    (count) => count === 3,
    WAIT_LIMITS
  );
  await extendStage(g);

  const outcome = await wait;
  assert.equal(outcome.status, "mention", transport.taken.join(", "));
  assert.equal(
    transport.taken.filter((entry) => entry === "status:unreachable").length,
    3
  );
  assert.equal(planningCyclesOf(await stateOf(g)), 6);
});

test("held, then extended after the daemon state file was unreadable for a while: the wait exits 0 with one cycle", async (t) => {
  const g = await governedThread(t);
  const transport = transportOf();
  const { wait } = await heldWait(g, transport);

  const statePath = daemonStatePath(g.daemon.dataDir);
  const reads = t.mock.method(productionDaemonFiles, "readRuntime");
  const readsBefore = reads.mock.callCount();
  await fs.writeFile(statePath, "{ not json");
  // The held wait reads the state file on each tick. A read after the write happens inside the unreadable window.
  await waitForCondition(
    () => reads.mock.callCount() > readsBefore,
    WAIT_LIMITS
  );
  // The extension is the later event the wait is held for: it lands while the state file is unreadable.
  await extendStage(g);
  await fs.rm(statePath, { force: true });

  const outcome = await settledWithin(wait);
  assert.equal(outcome.status, "mention", transport.taken.join(", "));
  assert.equal(planningCyclesOf(await stateOf(g)), 6);
});

test("a refused token on a reservation after contact ends the wait at once, with no tolerance", async (t) => {
  const g = await governedThread(t);
  const since = await cursorOf(g);
  await mentionOf(g);
  const transport = transportOf();
  transport.lanes.reservation.push(UNAUTHORIZED);

  const outcome = await governedWait(g, since, transport.fetcher);

  assert.deepEqual(outcome, {
    status: "daemon_unavailable",
    error: "reservation_http_401"
  });
});

test("a daemon unreachable at the first contact that answers inside the window releases the mention", async (t) => {
  const g = await governedThread(t);
  const since = await cursorOf(g);
  await mentionOf(g);
  const transport = transportOf();
  transport.lanes.status.push(UNREACHABLE);
  const outcome = await governedWait(g, since, transport.fetcher);
  assert.equal(outcome.status, "mention");
  assert.deepEqual(transport.taken.slice(0, 2), [
    "status:unreachable",
    "status:pass"
  ]);
});
