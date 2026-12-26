import assert from "node:assert/strict";
import test from "node:test";
import {
  awaitMarcReady,
  createReadinessWatch,
  MCP_READY_WAIT_MS,
  ReadinessRefusal,
  STARTUP_METHOD,
  type ReadinessInput,
  type ReadinessRequest,
  type ReadinessWatch
} from "../src/daemon/codex-mcp-readiness.js";

const THREAD = "thread-1";
const listOf = (runtimeStatus: string, toolsError: string | null = null) => ({
  data: [{ name: "mcp-marc", runtimeStatus, toolsError }]
});
const STARTING = listOf("starting");
const CONNECTED = listOf("connected");
const STARTING_WITH_ERROR = listOf("starting", "discovery not ready");
const CONNECTED_WITH_ERROR = listOf("connected", "catalog unavailable");

/** The list answers, one per read. The last one repeats once they run out. `reads` counts the requests. */
function answersInOrder(answers: unknown[]): {
  request: ReadinessRequest;
  reads: () => number;
} {
  let reads = 0;
  return {
    request: async () => {
      const answer = answers[Math.min(reads, answers.length - 1)];
      reads += 1;
      return answer;
    },
    reads: () => reads
  };
}

function gateOf(
  request: ReadinessRequest,
  overrides: Partial<ReadinessInput> = {}
): ReadinessInput {
  return {
    request,
    watch: createReadinessWatch(),
    threadId: THREAD,
    since: 0,
    deadlineAt: Date.now() + MCP_READY_WAIT_MS,
    now: () => Date.now(),
    ...overrides
  };
}

function notify(
  watch: ReturnType<typeof createReadinessWatch>,
  status: string
): void {
  watch.observe(STARTUP_METHOD, {
    threadId: THREAD,
    name: "mcp-marc",
    status
  });
}

/** A watch whose pauses are recorded and advance a manual clock, so every read lands at an exact instant. */
function pacedWatch(
  clock: { now: number },
  landing: Map<number, () => void> = new Map()
): { watch: ReadinessWatch; pauses: number[] } {
  const pauses: number[] = [];
  const watch: ReadinessWatch = {
    ...createReadinessWatch(),
    waitChange: (_threadId, windowMs) => {
      pauses.push(windowMs);
      clock.now += windowMs;
      landing.get(pauses.length)?.();
      return Promise.resolve();
    }
  };
  return { watch, pauses };
}

const isRefusal = (outcome: string) => (error: unknown) =>
  error instanceof ReadinessRefusal && error.outcome === outcome;

test("a ready notification that lands during a pause releases the turn at the next read, though the list still says starting", async () => {
  const clock = { now: 0 };
  const landing = new Map<number, () => void>();
  const { watch, pauses } = pacedWatch(clock, landing);
  landing.set(1, () => notify(watch, "starting"));
  landing.set(2, () => notify(watch, "ready"));
  const { request, reads } = answersInOrder([STARTING]);
  await awaitMarcReady(
    gateOf(request, {
      watch,
      now: () => clock.now,
      pollMs: 1000,
      deadlineAt: 5000
    })
  );
  // Each pause is one poll. The ready notification landed in the second pause, so the third read released the turn.
  assert.deepEqual(pauses, [1000, 1000]);
  assert.equal(reads(), 3);
  assert.equal(clock.now, 2000);
});

test("a host with no notification is polled, and releases before the window once the list says connected", async () => {
  const { request, reads } = answersInOrder([
    STARTING,
    STARTING,
    STARTING,
    CONNECTED
  ]);
  const started = Date.now();
  await awaitMarcReady(gateOf(request, { pollMs: 20 }));
  assert.equal(reads(), 4);
  assert.ok(Date.now() - started < MCP_READY_WAIT_MS);
});

test("a starting entry with a catalog error stays pending, and connected without an error releases", async () => {
  const { request, reads } = answersInOrder([STARTING_WITH_ERROR, CONNECTED]);
  await awaitMarcReady(gateOf(request, { pollMs: 20 }));
  assert.equal(reads(), 2);
});

test("a connected entry with a catalog error refuses at once, and no later read releases it", async () => {
  const { request, reads } = answersInOrder([CONNECTED_WITH_ERROR, CONNECTED]);
  await assert.rejects(
    awaitMarcReady(gateOf(request, { pollMs: 20 })),
    isRefusal("required_mcp_failed")
  );
  assert.equal(reads(), 1);
});

test("a turn that ends during the wait stops it without waiting for the window", async () => {
  const controller = new AbortController();
  const { request } = answersInOrder([STARTING]);
  const started = Date.now();
  const pending = awaitMarcReady(
    gateOf(request, {
      signal: controller.signal,
      deadlineAt: Date.now() + 5000
    })
  );
  // The turn ends while the wait is in flight: the abort is the event, and no window has to pass for the wait to stop.
  controller.abort();
  await assert.rejects(pending, isRefusal("required_mcp_failed"));
  assert.ok(Date.now() - started < 1000);
});

test("the wait pauses one poll between reads, and its last pause is cut to the time left before the turn's deadline", async () => {
  const clock = { now: 0 };
  const { watch, pauses } = pacedWatch(clock);
  const { request, reads } = answersInOrder([STARTING]);
  await assert.rejects(
    awaitMarcReady(
      gateOf(request, {
        watch,
        now: () => clock.now,
        pollMs: 1000,
        deadlineAt: 2500
      })
    ),
    isRefusal("required_mcp_failed")
  );
  assert.deepEqual(pauses, [1000, 1000, 500]);
  assert.equal(reads(), 4);
  assert.equal(clock.now, 2500);
});
