import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import { marcDir } from "../src/core/paths.js";
import { slotKey } from "../src/core/session-slots.js";
import { appendMessageInWorkspace } from "../src/core/threads.js";
import { tryWithWorkspaceWriteLock } from "../src/core/write-coordination.js";
import {
  waitHashOf,
  type ListenerDelegation
} from "../src/daemon/listener-file.js";
import { ARCHITECT, get, send } from "./daemon-session-http-fixtures.js";
import {
  CLIENT_PID,
  CODEX,
  mention,
  parse,
  patchStateFile,
  SESSION,
  started,
  tableOf,
  WAITER_PID
} from "./daemon-activation-reservation-fixtures.js";
import { HOST, NOW } from "./daemon-session-fixtures.js";

const WAIT_ID = "wait-id-reconcile";
const OTHER = "claude-second-architect";
const CLIENT_START = 1000;
const LONG_EXPIRY = "2099-01-01T00:00:00.000Z";
const RECONCILE_TABLE = tableOf({
  status: "available",
  rows: [
    { pid: WAITER_PID, ppid: CLIENT_PID },
    { pid: CLIENT_PID, ppid: 1, startedAt: CLIENT_START }
  ]
});

type ThreadState = {
  supervision?: { records: SupervisionRecord[] };
};

function delegationAt(generation: number): ListenerDelegation {
  return {
    principalSessionId: SESSION,
    helperSessionId: "helper-session-reconcile",
    recipient: CODEX,
    hostId: HOST,
    hostPid: CLIENT_PID,
    hostStartedAt: CLIENT_START,
    generation,
    createdAt: new Date(NOW).toISOString(),
    expiresAt: LONG_EXPIRY,
    waitHash: waitHashOf(WAIT_ID)
  };
}

function cardOf(
  messageId: string,
  recipient: string,
  status: SupervisionRecord["status"]
): SupervisionRecord {
  return {
    messageId,
    messageAt: new Date(NOW).toISOString(),
    recipient,
    stage: "planning",
    status,
    createdAt: new Date(NOW).toISOString(),
    expiresAt: LONG_EXPIRY,
    attempt: 0,
    runId: "run-before-grant"
  };
}

async function readState(
  dataDir: string,
  workspaceId: string,
  threadId: string
): Promise<ThreadState> {
  const filePath = path.join(
    dataDir,
    "threads",
    workspaceId,
    `${threadId}.json`
  );
  return JSON.parse(await fs.readFile(filePath, "utf8")) as ThreadState;
}

/** The statuses of the cards of one mention and recipient, in file order. */
function statusesOf(state: ThreadState, messageId: string, recipient: string) {
  const records = state.supervision?.records ?? [];
  return records
    .filter(
      (record) =>
        record.messageId === messageId && record.recipient === recipient
    )
    .map((record) => ({ status: record.status, reason: record.reason }));
}

/**
 * Starts a thread with the mention, the cards and the listeners the test needs, and the waiter bound. The
 * delegations are written from the bound generation, so the grant reads the slot the route reads.
 */
async function threadWith(
  t: TestContext,
  cards: (messageId: string) => SupervisionRecord[],
  delegations: (generation: number) => ListenerDelegation[]
) {
  const { daemon, ws, base } = await started(t, RECONCILE_TABLE);
  const message = await appendMessageInWorkspace(ws.info, ws.threadId, {
    agentId: ARCHITECT,
    body: mention(),
    role: "architect"
  });
  const key = slotKey({
    workspaceId: ws.info.id,
    threadId: ws.threadId,
    profile: CODEX
  });
  await patchStateFile<{
    slots: Record<string, { generation: number }>;
    listeners?: unknown;
    supervision?: unknown;
  }>(daemon.dataDir, ws.info.id, ws.threadId, (file) => {
    const generation = file.slots[key].generation;
    file.listeners = { enrollments: [], delegations: delegations(generation) };
    file.supervision = { records: cards(message.id), floors: {} };
  });
  return { daemon, ws, base, messageId: message.id };
}

/** The delegated waiter's reservation, sent with its wait id and pid as the wait command sends it. */
async function delegatedReservation(
  baseUrl: string,
  base: string,
  messageId: string
): Promise<Record<string, unknown>> {
  const reply = await send(baseUrl, "POST", `${base}/reservations`, {
    messageId,
    recipient: CODEX,
    runId: "run-delegated",
    waitId: WAIT_ID,
    pid: WAITER_PID
  });
  return parse(reply);
}

/** The reservation made while the waiter's lock is held, as the wait command holds it around its loop. */
async function reserveHoldingLock(
  daemon: { baseUrl: string },
  ws: { info: { rootPath: string }; threadId: string },
  base: string,
  messageId: string
): Promise<Record<string, unknown>> {
  const lockKey = `wait:${ws.threadId}:delegated:${waitHashOf(WAIT_ID).slice(0, 16)}`;
  const attempt = await tryWithWorkspaceWriteLock(
    marcDir(ws.info.rootPath),
    lockKey,
    () => delegatedReservation(daemon.baseUrl, base, messageId)
  );
  assert.ok(
    attempt.acquired,
    "the waiter's lock was not held during the grant"
  );
  return (attempt as { value: Record<string, unknown> }).value;
}

async function cyclesOf(baseUrl: string, base: string): Promise<number> {
  const view = parse(await get(baseUrl, base));
  return (view.budget as { cyclesUsed: number }).cyclesUsed;
}

test("a grant to a listening delegated waiter supersedes its waiting card in the same write", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    (id) => [cardOf(id, CODEX, "waiting")],
    (generation) => [delegationAt(generation)]
  );

  const reply = await reserveHoldingLock(daemon, ws, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.equal(reply.decision, "granted");
  assert.deepEqual(statusesOf(state, messageId, CODEX), [
    { status: "superseded", reason: "listening" }
  ]);
  assert.equal(state.supervision?.records.length, 1);
  assert.equal(await cyclesOf(daemon.baseUrl, base), 1);
});

test("an awaiting card of the same mention is superseded by the same grant", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    (id) => [cardOf(id, CODEX, "awaiting_confirmation")],
    (generation) => [delegationAt(generation)]
  );

  await reserveHoldingLock(daemon, ws, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.deepEqual(statusesOf(state, messageId, CODEX), [
    { status: "superseded", reason: "listening" }
  ]);
});

test("a starting card of the same mention is left as it is", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    (id) => [cardOf(id, CODEX, "starting")],
    (generation) => [delegationAt(generation)]
  );

  await reserveHoldingLock(daemon, ws, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.deepEqual(statusesOf(state, messageId, CODEX), [
    { status: "starting", reason: undefined }
  ]);
});

test("a waiting card of another recipient is left as it is", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    (id) => [cardOf(id, OTHER, "waiting")],
    (generation) => [delegationAt(generation)]
  );

  await reserveHoldingLock(daemon, ws, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.deepEqual(statusesOf(state, messageId, OTHER), [
    { status: "waiting", reason: undefined }
  ]);
});

test("without the waiter's lock the grant leaves the waiting card as it is", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    (id) => [cardOf(id, CODEX, "waiting")],
    (generation) => [delegationAt(generation)]
  );

  const reply = await delegatedReservation(daemon.baseUrl, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.equal(reply.decision, "granted");
  assert.deepEqual(statusesOf(state, messageId, CODEX), [
    { status: "waiting", reason: undefined }
  ]);
});

test("a revoked delegation is not granted, and the waiting card stays", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    (id) => [cardOf(id, CODEX, "waiting")],
    () => []
  );

  const reply = await reserveHoldingLock(daemon, ws, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.notEqual(reply.decision, "granted");
  assert.deepEqual(statusesOf(state, messageId, CODEX), [
    { status: "waiting", reason: undefined }
  ]);
});

test("a grant with no card costs the same single cycle as a superseding grant", async (t) => {
  const { daemon, ws, base, messageId } = await threadWith(
    t,
    () => [],
    (generation) => [delegationAt(generation)]
  );

  const reply = await reserveHoldingLock(daemon, ws, base, messageId);
  const state = await readState(daemon.dataDir, ws.info.id, ws.threadId);

  assert.equal(reply.decision, "granted");
  assert.deepEqual(statusesOf(state, messageId, CODEX), []);
  assert.equal(await cyclesOf(daemon.baseUrl, base), 1);
});
