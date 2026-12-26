import assert from "node:assert/strict";
import fs from "node:fs";
import test, { type TestContext } from "node:test";
import { IDENTIFIED_LEASE_TTL_MS } from "../src/core/client-identity.js";
import { registerAgent } from "../src/core/workspace.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import { slotKey } from "../src/core/session-slots.js";
import {
  waitHashOf,
  type ListenerDelegation
} from "../src/daemon/listener-file.js";
import { ARCHITECT, send } from "./daemon-session-http-fixtures.js";
import {
  cardPost,
  cardsOf,
  editState,
  isoOf,
  parseReply,
  pass,
  postIn,
  stateFileOf,
  supervisedThread,
  type Thread
} from "./daemon-supervision-fixtures.js";
import { waitUntil } from "./wait-until.js";

/**
 * A Codex principal whose identified call and host are in the table, with a delegation whose wait lock is not held:
 * the mention gets a waiting card held as unknown. Only the process table changes afterwards, so the change is seen by
 * a read alone: nothing is written and no thread event is announced.
 */
const CODEX = "codex-supervised-architect";
const SESSION = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const CLIENT_ID = "mcp-200-codex-supervised";
const HOST = "supervision-host";
const HOST_PID = 300;
const HOST_START = 5_000;
const MCP_PID = 200;
const WAIT_ID = "wait-id-codex-supervised";
const LONG_EXPIRY = "2099-01-01T00:00:00.000Z";
const MENTION = `Please review marc://@${CODEX} now.`;
/** The re-judge interval of this test. A short one lets the timer pick the change up quickly. */
const REJUDGE_MS = 5;
/** The presence cache of the host table is 2 s on the thread clock, so the clock moves past it. */
const PRESENCE_CACHE_CLEAR_MS = 3_000;
const HOST_ROWS: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: HOST_PID, ppid: 1, startedAt: HOST_START },
    { pid: MCP_PID, ppid: HOST_PID }
  ]
};
const HOST_GONE: ProcessTableRead = { status: "available", rows: [] };

type TableState = { value: ProcessTableRead };

async function codexThread(t: TestContext, table: TableState): Promise<Thread> {
  const thread = await supervisedThread(t, {
    processes: { list: async () => table.value },
    supervision: { rejudgeMs: REJUDGE_MS, settleMs: 0 }
  });
  await registerAgent(thread.root, {
    id: CODEX,
    role: "architect",
    model: "gpt-6.1-sol",
    client: "codex",
    description: "Codex architect for the supervised re-judge test."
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

/** The statuses and reasons of the cards one mention holds for the Codex recipient. */
async function codexCardsOf(
  thread: Thread,
  messageId: string
): Promise<Array<{ status: string; reason?: string }>> {
  const cards = await cardsOf(thread);
  return cards
    .filter((card) => card.messageId === messageId && card.recipient === CODEX)
    .map((card) => ({ status: card.status, reason: card.reason }));
}

/** The bytes and the modification time of the thread's state file: both change when a pass writes it. */
function fileStateOf(thread: Thread): { bytes: string; mtimeMs: number } {
  const file = stateFileOf(thread);
  return {
    bytes: fs.readFileSync(file, "utf8"),
    mtimeMs: fs.statSync(file).mtimeMs
  };
}

test("a waiting card that a slot change can clear leaves waiting when only a read shows the change, and the timer stops", async (t) => {
  const table: TableState = { value: HOST_ROWS };
  const thread = await codexThread(t, table);
  const message = await postIn(thread, ARCHITECT, MENTION);
  await pass(thread);
  assert.deepEqual(await codexCardsOf(thread, message.id), [
    { status: "waiting", reason: "not_listening" }
  ]);
  assert.equal(thread.daemon.server.supervision.rejudgeScheduled(), true);

  const before = fileStateOf(thread);
  await thread.daemon.server.supervision.passAll();
  assert.deepEqual(fileStateOf(thread), before);

  table.value = HOST_GONE;
  thread.clock.ms += PRESENCE_CACHE_CLEAR_MS;
  await waitUntil(
    async () =>
      (await codexCardsOf(thread, message.id)).every(
        (card) => card.status !== "waiting"
      ),
    {
      timeoutMs: 10_000,
      describe: () => "the card leaves waiting after the table change"
    }
  );
  await waitUntil(() => !thread.daemon.server.supervision.rejudgeScheduled(), {
    timeoutMs: 10_000,
    describe: () => "the re-judge timer stops once no such card is left"
  });
});

test("an open idle Codex session that closes leaves its card for the approval, and the approval starts the turn once", async (t) => {
  const table: TableState = { value: HOST_ROWS };
  const thread = await codexThread(t, table);
  const message = await postIn(thread, ARCHITECT, MENTION);
  await pass(thread);
  assert.deepEqual(await codexCardsOf(thread, message.id), [
    { status: "waiting", reason: "not_listening" }
  ]);
  table.value = HOST_GONE;
  thread.clock.ms += PRESENCE_CACHE_CLEAR_MS;
  await waitUntil(
    async () =>
      (await codexCardsOf(thread, message.id)).every(
        (card) => card.status === "awaiting_confirmation"
      ),
    {
      timeoutMs: 10_000,
      describe: () => "the card awaits the approval once the session closes"
    }
  );
  assert.deepEqual(thread.runs.starts, []);
  const first = await cardPost(thread, "approve", message.id, CODEX);
  assert.equal(parseReply(first).decision, "started");
  const second = await cardPost(thread, "approve", message.id, CODEX);
  assert.equal(second.status, 409);
  assert.equal(thread.runs.starts.length, 1);
});
