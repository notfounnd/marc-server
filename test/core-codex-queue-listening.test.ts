import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deliveryRouteOf,
  daemonListeningOf,
  isHostedHandoff,
  judgeSupervision
} from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionFacts
} from "../src/core/activation-supervision-types.js";
import {
  queueListeningOf,
  type QueueListeningInput
} from "../src/core/codex-queue-listening.js";
import type { SlotDetails } from "../src/core/session-slots.js";
import type { CodexNativeFact, ProcessRow } from "../src/core/process-table.js";

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a7d";
const OTHER = "019f2a3b-0000-7e4f-8a9b-0c1d2e3f4a7e";
const MESSAGE_AT = "2026-11-17T10:00:00.000Z";

const OWNER_PID = 300;
const OWNER_START = 5000;

/** The owner row of the live TUI, as the host's table lists it, with no resume (a TUI opened by hand). */
const OWNER_ROW: CodexNativeFact = { pid: OWNER_PID, startedAt: OWNER_START };

/** A slot that a Codex TUI open without remote and on this host, with its owner alive. */
function inputWith(patch: Partial<QueueListeningInput>): QueueListeningInput {
  return {
    policyEnabled: true,
    sameHost: true,
    client: "codex",
    nativeSessionId: NATIVE,
    nativePending: false,
    owner: { clientPid: OWNER_PID, clientStartedAt: OWNER_START },
    natives: [OWNER_ROW],
    table: undefined,
    turnRunning: false,
    ...patch
  };
}

test("a TUI opened by hand, whose owner is alive and not remote, listens through the queue", () => {
  assert.equal(queueListeningOf(inputWith({})), true);
});

test("a copied TUI listens when its resume names the slot's own native id", () => {
  const natives = [{ ...OWNER_ROW, nativeSessionId: NATIVE }];
  assert.equal(queueListeningOf(inputWith({ natives })), true);
});

test("a live resume of another session never proves this slot", () => {
  const natives = [{ ...OWNER_ROW, nativeSessionId: OTHER }];
  assert.equal(queueListeningOf(inputWith({ natives })), false);
});

test("a copied TUI listens when its recorded owner is gone and one live resume names the slot's own session", () => {
  const natives = [{ pid: 400, startedAt: 6000, nativeSessionId: NATIVE }];
  assert.equal(queueListeningOf(inputWith({ natives })), true);
});

test("two live resumes of the slot's own session are ambiguous and prove nothing", () => {
  const natives = [
    { pid: 400, startedAt: 6000, nativeSessionId: NATIVE },
    { pid: 401, startedAt: 6100, nativeSessionId: NATIVE }
  ];
  const owner = { clientPid: 999, clientStartedAt: 1 };
  assert.equal(queueListeningOf(inputWith({ natives, owner })), false);
  assert.equal(
    queueListeningOf(inputWith({ natives: [...natives, OWNER_ROW] })),
    false
  );
});

/**
 * The host's table of one launcher chain, in the real shape: a codex.exe launcher (the nvm shim), the node that runs its
 * script, and the native codex.exe that node starts. The launcher and the native share one resume, so they are one TUI.
 */
const CHAIN_TABLE: ProcessRow[] = [
  { pid: 90, ppid: 1, startedAt: 5900 },
  { pid: 100, ppid: 90, startedAt: 6000 },
  { pid: 101, ppid: 100, startedAt: 6000 },
  { pid: 102, ppid: 101, startedAt: 6000 }
];
const CHAIN_NATIVES: CodexNativeFact[] = [
  { pid: 100, startedAt: 6000, nativeSessionId: NATIVE },
  { pid: 102, startedAt: 6000, nativeSessionId: NATIVE }
];
const DEAD_OWNER = { clientPid: 999, clientStartedAt: 1 };

test("a launcher chain whose native carries the same resume is one TUI, so the copied open listens", () => {
  const input = inputWith({
    natives: CHAIN_NATIVES,
    owner: DEAD_OWNER,
    table: CHAIN_TABLE
  });
  assert.equal(queueListeningOf(input), true);
});

test("two independent chains that resume the slot's session are ambiguous and prove nothing", () => {
  const table: ProcessRow[] = [
    { pid: 90, ppid: 1, startedAt: 5900 },
    { pid: 100, ppid: 90, startedAt: 6000 },
    { pid: 190, ppid: 1, startedAt: 5900 },
    { pid: 200, ppid: 190, startedAt: 6000 }
  ];
  const natives = [
    { pid: 100, startedAt: 6000, nativeSessionId: NATIVE },
    { pid: 200, startedAt: 6000, nativeSessionId: NATIVE }
  ];
  const input = inputWith({ natives, owner: DEAD_OWNER, table });
  assert.equal(queueListeningOf(input), false);
});

test("a chain row the table cannot place is unknown, so no leaf is chosen", () => {
  const table = CHAIN_TABLE.filter((row) => row.pid !== 102);
  const input = inputWith({
    natives: CHAIN_NATIVES,
    owner: DEAD_OWNER,
    table
  });
  assert.equal(queueListeningOf(input), false);
});

test("a chain whose native is --remote is a hosted client, so the queue does not prove it", () => {
  const natives: CodexNativeFact[] = [
    { pid: 100, startedAt: 6000, nativeSessionId: NATIVE },
    {
      pid: 102,
      startedAt: 6000,
      nativeSessionId: NATIVE,
      remote: "ws://127.0.0.1:4500"
    }
  ];
  const input = inputWith({ natives, owner: DEAD_OWNER, table: CHAIN_TABLE });
  assert.equal(queueListeningOf(input), false);
});

test("a live resume of another session, with the recorded owner gone, never proves this slot", () => {
  const natives = [{ pid: 400, startedAt: 6000, nativeSessionId: OTHER }];
  const owner = { clientPid: 999, clientStartedAt: 1 };
  assert.equal(queueListeningOf(inputWith({ natives, owner })), false);
});

test("a live resume with --remote never proves the queue, even when the recorded owner is gone", () => {
  const natives = [
    {
      pid: 400,
      startedAt: 6000,
      nativeSessionId: NATIVE,
      remote: "ws://127.0.0.1:4500"
    }
  ];
  const owner = { clientPid: 999, clientStartedAt: 1 };
  assert.equal(queueListeningOf(inputWith({ natives, owner })), false);
});

test("an owner whose pid was reused by a process with another start does not prove the slot", () => {
  const natives = [{ pid: OWNER_PID, startedAt: 9999 }];
  assert.equal(queueListeningOf(inputWith({ natives })), false);
});

test("a remote owner is a hosted client, never a queue listener", () => {
  const natives = [{ ...OWNER_ROW, remote: "ws://127.0.0.1:4500" }];
  assert.equal(queueListeningOf(inputWith({ natives })), false);
});

test("an unreadable host table, or no owner row, answers false", () => {
  assert.equal(queueListeningOf(inputWith({ natives: undefined })), false);
  assert.equal(queueListeningOf(inputWith({ natives: [] })), false);
});

test("each missing part answers false: policy, host, client, native id, owner", () => {
  assert.equal(queueListeningOf(inputWith({ policyEnabled: false })), false);
  assert.equal(queueListeningOf(inputWith({ sameHost: false })), false);
  assert.equal(queueListeningOf(inputWith({ client: "claude-code" })), false);
  assert.equal(queueListeningOf(inputWith({ nativePending: true })), false);
  assert.equal(queueListeningOf(inputWith({ nativeSessionId: "" })), false);
  const owner = { clientPid: undefined, clientStartedAt: OWNER_START };
  assert.equal(queueListeningOf(inputWith({ owner })), false);
});

test("a queue listener is a listener for the slot judgment, and its route is the queue", () => {
  const slot = {
    state: "unknown",
    details: {
      busy: false,
      listening: true,
      reason: "idle_no_call",
      pastConflict: false
    } as SlotDetails,
    sameHost: true,
    identityVerified: false,
    queueListening: true
  } as SlotFacts;
  assert.equal(daemonListeningOf(slot), true);
  assert.equal(deliveryRouteOf(slot), "queue");
  const facts = {
    reservation: { status: "granted" },
    slot,
    existing: undefined,
    messageAt: MESSAGE_AT,
    floor: undefined
  } as unknown as SupervisionFacts;
  assert.deepEqual(judgeSupervision(facts), {
    action: "none",
    reason: "listening"
  });
  assert.equal(
    isHostedHandoff({
      slot,
      existing: undefined,
      granted: true,
      messageAt: MESSAGE_AT,
      floor: undefined
    }),
    true
  );
});

test("a hosted slot keeps the App Server route, and a slot with neither listens for no daemon route", () => {
  const hosted = { hostedListening: true, sameHost: true } as SlotFacts;
  assert.equal(deliveryRouteOf(hosted), "hosted");
  assert.equal(daemonListeningOf({ sameHost: true } as SlotFacts), false);
  assert.equal(daemonListeningOf(undefined), false);
});
