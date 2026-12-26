import assert from "node:assert/strict";
import { test } from "node:test";
import {
  queueListeningOf,
  turnRunningOf,
  type QueueListeningInput
} from "../src/core/codex-queue-listening.js";
import {
  parseCodexProcessRows,
  type CodexNativeFact,
  type CodexProcessesRead
} from "../src/core/process-table.js";
import type { SlotState } from "../src/core/session-slots.js";

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a7d";
const EXEC_COMMAND = `"C:\\Users\\dev\\.nodejs\\codex.exe" --no-daemon exec resume ${NATIVE}`;
const TUI_COMMAND = `"C:\\Users\\dev\\.nodejs\\codex.exe" --no-daemon resume ${NATIVE}`;

/** One candidate line in the shape the host reader writes: pid, start, image, readable, and the command line in base64. */
function rowOf(pid: number, startedAt: number, commandLine: string): string {
  const encoded = Buffer.from(commandLine, "utf8").toString("base64");
  return [pid, startedAt, "codex.exe", "1", encoded].join("\t");
}

/** The available reading of the candidate lines, as the host table gives it. */
function readingOf(
  lines: string[]
): Extract<CodexProcessesRead, { status: "available" }> {
  const read = parseCodexProcessRows(lines.join("\n"));
  assert.equal(read.status, "available");
  return read as Extract<CodexProcessesRead, { status: "available" }>;
}

test("an exec resume is a host-side native: it names no session of the TUI kind, and no resume of it", () => {
  const read = readingOf([rowOf(500, 6000, EXEC_COMMAND)]);
  assert.deepEqual(read.resumes, []);
  assert.deepEqual(read.natives, [{ pid: 500, startedAt: 6000, notTui: true }]);
});

test("an exec run whose prompt quotes resume is host-side too, and names no session", () => {
  const command = `codex.exe exec "resume ${NATIVE}"`;
  const read = readingOf([rowOf(500, 6000, command)]);
  assert.deepEqual(read.resumes, []);
  assert.deepEqual(read.natives, [{ pid: 500, startedAt: 6000, notTui: true }]);
});

test("an option before exec is skipped, and the exec run is still host-side", () => {
  const command = `codex.exe --enable wake_on_agent_messages exec --json resume ${NATIVE}`;
  const read = readingOf([rowOf(500, 6000, command)]);
  assert.deepEqual(read.natives, [{ pid: 500, startedAt: 6000, notTui: true }]);
});

test("an interactive resume is a TUI, and stays a resume of the session", () => {
  const read = readingOf([rowOf(700, 6000, TUI_COMMAND)]);
  assert.deepEqual(read.resumes, [
    { pid: 700, startedAt: 6000, nativeSessionId: NATIVE }
  ]);
  assert.deepEqual(read.natives, [
    { pid: 700, startedAt: 6000, nativeSessionId: NATIVE }
  ]);
});

const EXEC_ROW: CodexNativeFact = { pid: 500, startedAt: 6000, notTui: true };
const TUI_ROW: CodexNativeFact = {
  pid: 700,
  startedAt: 6000,
  nativeSessionId: NATIVE
};

/** A slot open on this host with a policy on, and no daemon turn: the owner is the dead pid 999. */
const BASE: QueueListeningInput = {
  policyEnabled: true,
  sameHost: true,
  client: "codex",
  nativeSessionId: NATIVE,
  nativePending: false,
  owner: { clientPid: 999, clientStartedAt: 1 },
  natives: [],
  table: undefined,
  turnRunning: false
};

test("a headless exec run of the slot's id, owned by its own pid, is not a queue listener", () => {
  const input = {
    ...BASE,
    natives: [EXEC_ROW],
    owner: { clientPid: 500, clientStartedAt: 6000 }
  };
  assert.equal(queueListeningOf(input), false);
});

test("a headless exec run of the slot's id is no TUI even when the recorded owner is gone", () => {
  assert.equal(queueListeningOf({ ...BASE, natives: [EXEC_ROW] }), false);
});

test("a TUI resume and an exec run of the same id are decided by the TUI alone, with no ambiguity", () => {
  const natives = [TUI_ROW, EXEC_ROW];
  assert.equal(queueListeningOf({ ...BASE, natives }), true);
  const owned = {
    ...BASE,
    natives,
    owner: { clientPid: 700, clientStartedAt: 6000 }
  };
  assert.equal(queueListeningOf(owned), true);
});

test("a daemon turn holding the slot is not a queue listener, even with a live TUI owner", () => {
  const input = {
    ...BASE,
    natives: [TUI_ROW],
    owner: { clientPid: 700, clientStartedAt: 6000 },
    turnRunning: true
  };
  assert.equal(queueListeningOf(input), false);
});

const TURN: SlotState = {
  state: "online",
  details: {
    busy: true,
    listening: false,
    reason: "turn_running",
    pastConflict: false
  }
};
const IDLE: SlotState = {
  state: "unknown",
  details: {
    busy: false,
    listening: false,
    reason: "idle_no_call",
    pastConflict: false
  }
};

test("turnRunningOf reads the daemon's own supervised turn, and only that reason", () => {
  assert.equal(turnRunningOf(TURN), true);
  assert.equal(turnRunningOf(IDLE), false);
});
