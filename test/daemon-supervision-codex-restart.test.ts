import assert from "node:assert/strict";
import test from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import {
  pendingNativeIdOf,
  slotKey,
  type SessionBinding,
  type SlotKey
} from "../src/core/session-slots.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import {
  endRestartedCodex,
  endStartingCodex
} from "../src/daemon/supervision-restart.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

const SLOT: SlotKey = {
  workspaceId: "ws-restart",
  threadId: "thread-restart",
  profile: "codex-software-architect"
};
/** The App Server pid the card recorded, and the start instant the card recorded for it. */
const PID = 41_001;
const STARTED_AT = "2026-11-14T11:50:00.000Z";

function runningCard(): SupervisionRecord {
  return {
    messageId: "msg_restart",
    messageAt: "2026-11-14T11:49:00.000Z",
    recipient: SLOT.profile,
    stage: "execution",
    status: "running",
    createdAt: "2026-11-14T11:49:00.000Z",
    expiresAt: "2026-11-15T11:49:00.000Z",
    attempt: 1,
    runId: "run-restart",
    turn: {
      generation: 2,
      mode: "resume",
      fingerprint: "fingerprint-restart",
      continuation: false,
      pid: PID,
      startedAt: STARTED_AT,
      deadlineAt: "2026-11-14T12:50:00.000Z",
      runningAt: "2026-11-14T11:50:00.000Z"
    }
  };
}

function fileWith(card: SupervisionRecord): ThreadFile {
  const binding: SessionBinding = {
    workspaceId: SLOT.workspaceId,
    threadId: SLOT.threadId,
    profile: SLOT.profile,
    client: "codex",
    nativeSessionId: "f5-thread-restart",
    hostId: "host-restart",
    origin: "supervisor",
    generation: 2,
    owner: {
      ownerToken: "owner-restart",
      clientPid: PID,
      clientStartedAt: Date.parse(STARTED_AT)
    },
    boundAt: "2026-11-14T11:40:00.000Z",
    conflicts: []
  };
  return {
    version: 1,
    generation: 2,
    slots: { [slotKey(SLOT)]: binding },
    supervision: { records: [card], floors: {} }
  } as unknown as ThreadFile;
}

test("a Codex run the restart left behind ends as daemon_restarted and releases its binding, when the OS table does not confirm its process", () => {
  const card = runningCard();
  const reused: ProcessTableRead = {
    status: "available",
    rows: [
      { pid: PID, ppid: 1, startedAt: Date.parse("2026-11-14T11:59:00.000Z") }
    ]
  };
  const next = endRestartedCodex({
    file: fileWith(card),
    card,
    slot: SLOT,
    endedAt: "2026-11-14T12:00:00.000Z",
    table: reused
  });
  const record = next?.supervision?.records?.[0];
  assert.equal(record?.status, "failed");
  assert.equal(record?.reason, "daemon_restarted");
  const binding = next?.slots[slotKey(SLOT)];
  assert.equal(binding?.endedAt, "2026-11-14T12:00:00.000Z");
  assert.equal(binding?.nativeSessionId, "f5-thread-restart");
});

test("a Codex run with no OS table keeps its recorded thread and ends as daemon_restarted, without a kill", () => {
  const card = runningCard();
  const next = endRestartedCodex({
    file: fileWith(card),
    card,
    slot: SLOT,
    endedAt: "2026-11-14T12:00:00.000Z",
    table: { status: "unavailable", reason: "empty_output" }
  });
  assert.equal(next?.supervision?.records?.[0]?.reason, "daemon_restarted");
  assert.equal(
    next?.slots[slotKey(SLOT)]?.nativeSessionId,
    "f5-thread-restart"
  );
  assert.equal(pendingNativeIdOf("run-restart"), "pending:run-restart");
});

test("a Codex card still starting ends as daemon_restarted, and its owner process is stopped only when the table shows it", () => {
  const card = { ...runningCard(), status: "starting" as const };
  const reused: ProcessTableRead = {
    status: "available",
    rows: [
      { pid: PID, ppid: 1, startedAt: Date.parse("2026-11-14T11:59:00.000Z") }
    ]
  };
  const next = endStartingCodex({
    file: fileWith(card),
    card,
    slot: SLOT,
    endedAt: "2026-11-14T12:00:00.000Z",
    table: reused,
    binding: fileWith(card).slots[slotKey(SLOT)]
  });
  assert.equal(next?.supervision?.records?.[0]?.reason, "daemon_restarted");
  assert.equal(next?.slots[slotKey(SLOT)]?.endedAt, "2026-11-14T12:00:00.000Z");
});
