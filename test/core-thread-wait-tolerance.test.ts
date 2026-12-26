import assert from "node:assert/strict";
import test from "node:test";
import type { ChatMessage } from "../src/core/types.js";
import { DAEMON_WINDOW_MS } from "../src/core/daemon-retry.js";
import {
  waitForMention,
  type PortCheck,
  type PortFailure,
  type PortReplies,
  type ReservationPort,
  type ReservationReply,
  type WaitDeps,
  type WaitOptions,
  type WaitOutcome
} from "../src/core/thread-wait.js";
import { steppingClock } from "./fake-retry-clock.js";
import { drivenBy, ManualTimers } from "./manual-scheduler.js";

const OK: PortCheck = { ok: true };

/** A daemon call that failed in transit: the loop retries it on the next poll, within the window. */
const TRANSIENT_CHECK: PortFailure = {
  ok: false,
  status: "daemon_unavailable",
  reason: "daemon_unreachable",
  transient: true
};

const TRANSIENT_REPLY: PortFailure = {
  ok: false,
  status: "daemon_unavailable",
  reason: "reservation_http_503",
  transient: true
};

/** A final failure, such as a refused token: the wait ends at once. */
const FINAL_REPLY: PortFailure = {
  ok: false,
  status: "daemon_unavailable",
  reason: "reservation_http_401"
};

function message(
  id: string,
  agentId: string,
  role: string,
  body: string
): ChatMessage {
  return {
    id,
    threadId: "thread-1",
    timestamp: "2026-11-05T10:00:00.000Z",
    agentId,
    role,
    body,
    artifacts: []
  } as ChatMessage;
}

const CURSOR = message("msg-cursor", "owner", "user", "Start.");
const MENTION = message(
  "msg-mention",
  "claude-software-architect",
  "architect",
  "Review marc://@claude-dev."
);

function reply(
  messageId: string,
  decision: ReservationReply["decision"],
  reason?: string
): ReservationReply {
  return {
    messageId,
    decision,
    stage: "planning",
    cycle: 1,
    reservation: `${messageId}:claude-dev`,
    reason
  };
}

const GRANTED: PortReplies = {
  ok: true,
  replies: [reply(MENTION.id, "granted")]
};

const REFUSED: PortReplies = {
  ok: true,
  replies: [reply(MENTION.id, "refused", "already_reserved")]
};

let timers = new ManualTimers();

/** The wait with its poll under the test's control: each poll it arms is fired by the driver, not by time. */
function waitDriven(options: WaitOptions, deps: WaitDeps) {
  return drivenBy(waitForMention(options, deps), timers, options.pollMs);
}

/** Each call takes the next scripted value; past the end, the fallback answers. */
function scripted<T>(values: readonly T[], fallback: T) {
  let index = 0;
  return {
    next(): T {
      const value = values[index] ?? fallback;
      index += 1;
      return value;
    },
    calls(): number {
      return index;
    }
  };
}

/** A governed port with scripted checks and replies. Every reservation request is recorded. */
function fakePort(
  checks: readonly PortCheck[],
  replies: readonly PortReplies[],
  replyFallback: PortReplies = GRANTED
) {
  const asked: string[][] = [];
  const checkScript = scripted<PortCheck>(checks, OK);
  const replyScript = scripted<PortReplies>(replies, replyFallback);
  const port: ReservationPort = {
    check: async () => checkScript.next(),
    reserve: async (messageIds) => {
      asked.push([...messageIds]);
      return replyScript.next();
    }
  };
  return { port, asked, checkCalls: () => checkScript.calls() };
}

function depsOf(
  messages: ChatMessage[],
  port: ReservationPort,
  now?: () => number
): WaitDeps {
  // Each wait gets its own timers, so a test never fires the timers another test armed.
  timers = new ManualTimers();
  return {
    readSnapshot: async () => ({ messages, closed: false, policyActive: true }),
    watch: () => ({ close() {} }),
    timers,
    reservations: port,
    now
  };
}

function optionsOf(overrides: Partial<WaitOptions> = {}): WaitOptions {
  return {
    afterMessageId: CURSOR.id,
    mention: "claude-dev",
    architects: ["claude-software-architect", "codex-software-architect"],
    maxChain: 3,
    timeoutMs: 3000,
    pollMs: 2,
    signal: new AbortController().signal,
    ...overrides
  };
}

function reservationsOf(outcome: WaitOutcome): ReservationReply[] | undefined {
  return (outcome as { reservations?: ReservationReply[] }).reservations;
}

test("the default daemon window is 60 seconds", () => {
  assert.equal(DAEMON_WINDOW_MS, 60_000);
});

test("a transient reply failure after contact is retried on the next poll, and one grant releases the mention", async () => {
  const { port, asked } = fakePort([OK, OK], [TRANSIENT_REPLY, GRANTED]);

  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: DAEMON_WINDOW_MS }),
    depsOf([CURSOR, MENTION], port)
  );

  assert.equal(outcome.status, "mention");
  assert.deepEqual(asked, [[MENTION.id], [MENTION.id]]);
  assert.deepEqual(reservationsOf(outcome), [reply(MENTION.id, "granted")]);
});

test("a transient failure that lasts the whole window ends the wait as daemon_unavailable, with the reason", async () => {
  const { port, asked } = fakePort([OK], [], TRANSIENT_REPLY);

  const outcome = await waitDriven(
    optionsOf({ timeoutMs: 10_000, daemonWindowMs: 50 }),
    depsOf([CURSOR, MENTION], port)
  );

  assert.deepEqual(outcome, {
    status: "daemon_unavailable",
    error: "unavailable_for_window: reservation_http_503"
  });
  assert.ok(asked.length >= 2, `retries before the window: ${asked.length}`);
});

/** A final failure at the first contact: a refused token, which no retry changes. */
const FINAL_CHECK: PortFailure = {
  ok: false,
  status: "daemon_unavailable",
  reason: "token_rejected"
};

test("a transient failure at the first contact is retried inside the window, and nothing is reserved before the first answer", async () => {
  const { port, asked, checkCalls } = fakePort(
    [TRANSIENT_CHECK, TRANSIENT_CHECK, OK],
    [GRANTED]
  );
  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: DAEMON_WINDOW_MS }),
    depsOf([CURSOR, MENTION], port, steppingClock(1_000))
  );
  assert.deepEqual(reservationsOf(outcome), [reply(MENTION.id, "granted")]);
  assert.deepEqual([checkCalls(), asked], [3, [[MENTION.id]]]);
});

test("a transient failure at the first contact that lasts the whole window ends the wait as daemon_unavailable", async () => {
  // The first failure, read at 40 ms, starts the window of 100 ms. The fourth failure, read at 160 ms, ends it.
  const { port, asked, checkCalls } = fakePort(
    [TRANSIENT_CHECK, TRANSIENT_CHECK, TRANSIENT_CHECK, TRANSIENT_CHECK],
    []
  );
  const outcome = await waitDriven(
    optionsOf({ timeoutMs: 10_000, daemonWindowMs: 100 }),
    depsOf([CURSOR, MENTION], port, steppingClock(40))
  );
  assert.deepEqual(outcome, {
    status: "daemon_unavailable",
    error: "unavailable_for_window: daemon_unreachable"
  });
  assert.deepEqual([checkCalls(), asked.length], [4, 0]);
});

test("a final failure at the first contact, such as a refused token, ends the wait at once inside a long window", async () => {
  const { port, asked, checkCalls } = fakePort([FINAL_CHECK], []);
  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: DAEMON_WINDOW_MS }),
    depsOf([CURSOR, MENTION], port, steppingClock(1_000))
  );
  assert.deepEqual(outcome, {
    status: "daemon_unavailable",
    error: "token_rejected"
  });
  assert.deepEqual([checkCalls(), asked.length], [1, 0]);
});

test("a final reservation failure after contact ends the wait at once, with no tolerance", async () => {
  const { port, asked } = fakePort([OK], [FINAL_REPLY]);

  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: DAEMON_WINDOW_MS }),
    depsOf([CURSOR, MENTION], port)
  );

  assert.deepEqual(outcome, {
    status: "daemon_unavailable",
    error: "reservation_http_401"
  });
  assert.equal(asked.length, 1);
});

test("a semantic refusal ends the wait at once, inside a long window", async () => {
  const { port, asked } = fakePort([OK], [REFUSED]);

  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: DAEMON_WINDOW_MS }),
    depsOf([CURSOR, MENTION], port)
  );

  assert.equal(outcome.status, "activation_refused");
  assert.equal(asked.length, 1);
});

test("no reservation is sent while the daemon is unanswered, and the first full answer releases the mention", async () => {
  const { port, asked, checkCalls } = fakePort(
    [OK, TRANSIENT_CHECK, TRANSIENT_CHECK, OK],
    [TRANSIENT_REPLY, GRANTED]
  );

  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: DAEMON_WINDOW_MS }),
    depsOf([CURSOR, MENTION], port)
  );

  assert.equal(outcome.status, "mention");
  assert.deepEqual(asked, [[MENTION.id], [MENTION.id]]);
  assert.equal(checkCalls(), 4);
});

test("a healthy poll restarts the window: only an unbroken run of failures ends the wait", async () => {
  // Each check advances the clock by 40 ms. Unbroken runs of failures last 40, 40 and 120 ms; only
  // the last one reaches the 100 ms window. Without the restarts, the first run would end the wait.
  let clock = 0;
  const checks = scripted<PortCheck>(
    [
      OK,
      TRANSIENT_CHECK,
      TRANSIENT_CHECK,
      OK,
      TRANSIENT_CHECK,
      TRANSIENT_CHECK,
      OK,
      TRANSIENT_CHECK,
      TRANSIENT_CHECK,
      TRANSIENT_CHECK,
      TRANSIENT_CHECK
    ],
    OK
  );
  const port: ReservationPort = {
    check: async () => {
      clock += 40;
      return checks.next();
    },
    reserve: async () => GRANTED
  };

  const outcome = await waitDriven(
    optionsOf({ daemonWindowMs: 100 }),
    depsOf([CURSOR], port, () => clock)
  );

  assert.deepEqual(outcome, {
    status: "daemon_unavailable",
    error: "unavailable_for_window: daemon_unreachable"
  });
  assert.equal(checks.calls(), 11);
});
