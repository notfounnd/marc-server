import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { IDENTIFIED_LEASE_TTL_MS } from "../src/core/client-identity.js";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import { marcDir } from "../src/core/paths.js";
import { slotKey } from "../src/core/session-slots.js";
import { registerAgent } from "../src/core/workspace.js";
import { tryWithWorkspaceWriteLock } from "../src/core/write-coordination.js";
import {
  waitHashOf,
  type ListenerDelegation
} from "../src/daemon/listener-file.js";
import { ARCHITECT, get, send } from "./daemon-session-http-fixtures.js";
import { tableOf } from "./daemon-activation-reservation-fixtures.js";
import {
  cardsOf,
  editState,
  isoOf,
  pass,
  postIn,
  supervisedThread,
  type Thread
} from "./daemon-supervision-fixtures.js";

/**
 * The Codex principal of the E2E run: an App Server architect whose MCP calls are identified by its Codex
 * host. Its lease expires while the host lives, so its slot is unknown, which is the case the E2E found.
 */
const CODEX = "codex-supervised-architect";
const SESSION = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const CLIENT_ID = "mcp-200-codex-supervised";
const HOST = "supervision-host";
const HOST_PID = 300;
const HOST_START = 5_000;
const MCP_PID = 200;
const WAITER_PID = 400;
const WAIT_ID = "wait-id-codex-supervised";
const LONG_EXPIRY = "2099-01-01T00:00:00.000Z";
const MENTION = `Please review marc://@${CODEX} now.`;

/** The OS table of the host: the Codex host alive with its start, the MCP process and the delegated waiter. */
const HOST_TABLE = tableOf({
  status: "available",
  rows: [
    { pid: HOST_PID, ppid: 1, startedAt: HOST_START },
    { pid: MCP_PID, ppid: HOST_PID },
    { pid: WAITER_PID, ppid: HOST_PID }
  ]
});

type Cycles = { budget: { cyclesUsed: number } };
type SlotView = {
  profile: string;
  state: string;
  details: { reason: string; listening: boolean };
};

function lockKeyOf(thread: Thread): string {
  return `wait:${thread.threadId}:delegated:${waitHashOf(WAIT_ID).slice(0, 16)}`;
}

/**
 * The Codex principal bound and identified, with its lease, and its delegation confirmed and armed. The clock
 * moves past the lease, so the slot reads unknown while its host is alive, as the E2E run left it.
 */
async function codexThread(t: TestContext): Promise<Thread> {
  const thread = await supervisedThread(t, { processes: HOST_TABLE });
  await registerAgent(thread.root, {
    id: CODEX,
    role: "architect",
    model: "gpt-6.1-sol",
    client: "codex",
    description: "Codex architect for the supervised listening test."
  });
  thread.clock.ms = Date.now();
  const observed = await send(
    thread.daemon.baseUrl,
    "POST",
    "/api/sessions/observe",
    {
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      agentId: CODEX,
      observedAt: isoOf(thread.clock.ms),
      identity: {
        client: "codex",
        nativeSessionId: SESSION,
        pid: MCP_PID,
        ppid: HOST_PID,
        hostId: HOST
      }
    }
  );
  assert.equal(observed.status, 200);
  await send(thread.daemon.baseUrl, "PUT", `/api/leases/${CLIENT_ID}`, {
    workspaceId: thread.info.id,
    clientType: "mcp",
    ttlMs: IDENTIFIED_LEASE_TTL_MS,
    pid: MCP_PID,
    ppid: HOST_PID,
    hostId: HOST,
    associations: [
      {
        client: "codex",
        nativeSessionId: SESSION,
        identifiedAt: isoOf(thread.clock.ms),
        lastCallAt: isoOf(thread.clock.ms)
      }
    ]
  });
  thread.clock.ms += 2 * IDENTIFIED_LEASE_TTL_MS;
  await editState(thread, (file) => {
    const key = slotKey({
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      profile: CODEX
    });
    const delegation: ListenerDelegation = {
      principalSessionId: SESSION,
      helperSessionId: "helper-codex-listener",
      recipient: CODEX,
      hostId: HOST,
      hostPid: HOST_PID,
      hostStartedAt: HOST_START,
      generation: file.slots[key].generation,
      createdAt: isoOf(thread.clock.ms),
      expiresAt: LONG_EXPIRY,
      waitHash: waitHashOf(WAIT_ID)
    };
    file.listeners = { enrollments: [], delegations: [delegation] };
  });
  return thread;
}

/** Runs the writer while the delegated waiter's lock is held, as the wait command holds it around its loop. */
async function underDelegatedLock<T>(
  thread: Thread,
  writer: () => Promise<T>
): Promise<T> {
  const attempt = await tryWithWorkspaceWriteLock(
    marcDir(thread.info.rootPath),
    lockKeyOf(thread),
    writer
  );
  assert.ok(attempt.acquired, "the delegated waiter's lock was not held");
  return (attempt as { value: T }).value;
}

/** The delegated waiter's reservation, sent with its wait id and pid as the wait command sends it. */
async function delegatedGrant(
  thread: Thread,
  messageId: string
): Promise<Record<string, unknown>> {
  const reply = await send(
    thread.daemon.baseUrl,
    "POST",
    `${thread.base}/reservations`,
    {
      messageId,
      recipient: CODEX,
      runId: "run-codex-delegated",
      waitId: WAIT_ID,
      pid: WAITER_PID
    }
  );
  return JSON.parse(reply.text) as Record<string, unknown>;
}

/** The Codex slot as the sessions view shows it: its derived state, its reason and its listening flag. */
async function codexSlotOf(
  thread: Thread
): Promise<{ state: string; reason: string; listening: boolean }> {
  const view = JSON.parse(
    (
      await get(
        thread.daemon.baseUrl,
        `/api/workspaces/${thread.info.id}/threads/${thread.threadId}/sessions`
      )
    ).text
  ) as { slots: SlotView[] };
  return view.slots
    .filter((slot) => slot.profile === CODEX)
    .map((slot) => ({
      state: slot.state,
      reason: slot.details.reason,
      listening: slot.details.listening
    }))[0];
}

async function cyclesOf(thread: Thread): Promise<number> {
  const view = JSON.parse(
    (await get(thread.daemon.baseUrl, thread.base)).text
  ) as Cycles;
  return view.budget.cyclesUsed;
}

/** The statuses of the cards of one mention and the Codex recipient, in file order. */
async function codexCardsOf(
  thread: Thread,
  messageId: string
): Promise<Array<Pick<SupervisionRecord, "status" | "reason">>> {
  const cards = await cardsOf(thread);
  return cards
    .filter((card) => card.messageId === messageId && card.recipient === CODEX)
    .map((card) => ({ status: card.status, reason: card.reason }));
}

test("a Codex principal with an expired lease and a delegated wait gets no card, and one grant costs one cycle", async (t) => {
  const thread = await codexThread(t);

  const outcome = await underDelegatedLock(thread, async () => {
    const message = await postIn(thread, ARCHITECT, MENTION);
    await pass(thread);
    const slot = await codexSlotOf(thread);
    const reply = await delegatedGrant(thread, message.id);
    return { slot, reply };
  });

  assert.deepEqual(outcome.slot, {
    state: "online",
    reason: "listening_delegated",
    listening: true
  });
  assert.equal(outcome.reply.decision, "granted");
  assert.deepEqual(await cardsOf(thread), []);
  assert.equal(await cyclesOf(thread), 1);
  assert.deepEqual(thread.runs.starts, []);
});

test("the same mention without the delegated lock keeps a waiting card, held as not listening while the slot stays unknown", async (t) => {
  const thread = await codexThread(t);

  const message = await postIn(thread, ARCHITECT, MENTION);
  await pass(thread);

  assert.deepEqual(await codexSlotOf(thread), {
    state: "unknown",
    reason: "lease_expired_host_alive",
    listening: false
  });
  assert.deepEqual(await codexCardsOf(thread, message.id), [
    { status: "waiting", reason: "not_listening" }
  ]);
  assert.equal(await cyclesOf(thread), 0);
  assert.deepEqual(thread.runs.starts, []);
});

test("a Codex grant to the delegated waiter supersedes the waiting card the pass left", async (t) => {
  const thread = await codexThread(t);
  const message = await postIn(thread, ARCHITECT, MENTION);
  await pass(thread);

  const reply = await underDelegatedLock(thread, () =>
    delegatedGrant(thread, message.id)
  );

  assert.equal(reply.decision, "granted");
  assert.deepEqual(await codexCardsOf(thread, message.id), [
    { status: "superseded", reason: "listening" }
  ]);
  assert.equal(await cyclesOf(thread), 1);
  assert.deepEqual(thread.runs.starts, []);
});
