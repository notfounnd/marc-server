import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { appendMessageInWorkspace } from "../src/core/threads.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  CodexLeaseSource,
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import { ARCHITECT, send } from "./daemon-session-http-fixtures.js";
import { HOST } from "./daemon-session-fixtures.js";
import {
  CLIENT_PID,
  CODEX,
  MCP_PID,
  SESSION,
  WAITER_PID,
  mention,
  parse,
  started,
  tableOf
} from "./daemon-activation-reservation-fixtures.js";

/**
 * The J3 proof through the real delegated route, with no hand-built chain: enroll, confirm and arm as the listener
 * tests do, then a granted reservation through POST /reservations. The marker is read from the thread's state file,
 * and the state is derived from that file.
 */
const HELPER = "helper-codex";
const HELPER_PID = 4500;
const CLIENT_START = 1000;
const TABLE = tableOf({
  status: "available",
  rows: [
    { pid: WAITER_PID, ppid: CLIENT_PID },
    { pid: CLIENT_PID, ppid: 1, startedAt: CLIENT_START }
  ]
});
/** The owner's row, which is all the derivation reads of the host table. */
const TABLE_READ: ProcessTableRead = {
  status: "available",
  rows: [{ pid: CLIENT_PID, ppid: 1, startedAt: CLIENT_START }]
};

function callOf(nativeSessionId: string, pid: number) {
  return {
    client: "codex",
    nativeSessionId,
    pid,
    ppid: CLIENT_PID,
    hostId: HOST
  };
}

async function stateFileOf(
  dataDir: string,
  workspaceId: string,
  threadId: string
): Promise<ThreadFile> {
  const filePath = path.join(
    dataDir,
    "threads",
    workspaceId,
    `${threadId}.json`
  );
  return JSON.parse(await fs.readFile(filePath, "utf8")) as ThreadFile;
}

test("a delegated grant through the real route writes the marker for the principal's session, derives as notified and busy, and a second attempt writes nothing", async (t) => {
  const { daemon, ws, base } = await started(t, TABLE);
  const at = (route: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${route}`, body);
  const enroll = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  parse(
    await at("/listeners/confirm", {
      identity: callOf(SESSION, MCP_PID),
      enrollmentId: enroll.enrollmentId
    })
  );
  const armed = parse(
    await at("/listeners/arm", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  const message = await appendMessageInWorkspace(ws.info, ws.threadId, {
    agentId: ARCHITECT,
    body: mention(),
    role: "architect"
  });
  const grant = parse(
    await at("/reservations", {
      messageId: message.id,
      recipient: CODEX,
      runId: "run-1",
      pid: WAITER_PID,
      waitId: armed.waitId
    })
  );
  assert.equal(grant.decision, "granted");

  // (a) The marker is in the thread file, with the principal's own native session.
  const file = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);
  const marker = file.handoffs?.[0];
  assert.deepEqual(
    file.handoffs?.map((entry) => entry.runId),
    ["run-1"]
  );
  assert.equal(marker?.nativeSessionId, SESSION);
  assert.equal(marker?.host.pid, CLIENT_PID);

  // (b) The state derived from that file is notified and busy, with the principal's own pre-grant call still fresh.
  const binding = Object.values(file.slots).find(
    (entry) => entry.profile === CODEX
  ) as SessionBinding;
  assert.equal(marker?.generation, binding.generation);
  const preGrantCall: CodexLeaseSource = {
    nativeSessionId: SESSION,
    hostPid: CLIENT_PID,
    hostId: HOST,
    expiresAt: Date.parse(marker?.at ?? "") + 44_000,
    hostStartedAt: CLIENT_START
  };
  const sources: PresenceSources = {
    hostId: HOST,
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: TABLE_READ,
    codexLeases: [preGrantCall],
    handoffs: file.handoffs
  };
  const slot = deriveCodexSlotState(binding, sources, Date.now());
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "notified");
  assert.equal(slot.details.busy, true);

  // (c) A second attempt for the same message, with its own run, is not a new grant and writes no new marker.
  await at("/reservations", {
    messageId: message.id,
    recipient: CODEX,
    runId: "run-2",
    pid: WAITER_PID,
    waitId: armed.waitId
  });
  const after = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);
  assert.deepEqual(
    after.handoffs?.map((entry) => entry.runId),
    ["run-1"]
  );
});
