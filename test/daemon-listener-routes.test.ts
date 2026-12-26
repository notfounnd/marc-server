import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { appendMessageInWorkspace } from "../src/core/threads.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import { ARCHITECT, send } from "./daemon-session-http-fixtures.js";
import { HOST } from "./daemon-session-fixtures.js";
import {
  CODEX,
  CLIENT_PID,
  MCP_PID,
  SESSION,
  WAITER_PID,
  mention,
  parse,
  patchStateFile,
  reservationBody,
  started,
  tableOf
} from "./daemon-activation-reservation-fixtures.js";

const HELPER = "helper-codex";
const HELPER_PID = 4500;

/** The live table: the waiter under the bound client, whose start instant matches the listing. */
const TABLE = tableOf({
  status: "available",
  rows: [
    { pid: WAITER_PID, ppid: CLIENT_PID },
    { pid: CLIENT_PID, ppid: 1, startedAt: 1000 }
  ]
});

/** The identity an MCP call sends for a Codex call of one native session, through the shared host. */
function callOf(nativeSessionId: string, pid: number) {
  return {
    client: "codex",
    nativeSessionId,
    pid,
    ppid: CLIENT_PID,
    hostId: HOST
  };
}

test("a delegated wait reserves for the principal, and a revoked delegation refuses the stamp and the confirm", async (t) => {
  const { daemon, ws, base } = await started(t, TABLE);
  const at = (path: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${path}`, body);
  const enroll = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  const confirmed = parse(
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
  const granted = parse(
    await at("/reservations", {
      messageId: message.id,
      recipient: CODEX,
      runId: "run-1",
      pid: WAITER_PID,
      waitId: armed.waitId
    })
  );
  const stamped = parse(await at("/stamp", { agentId: CODEX }));
  const revoked = parse(
    await at("/listeners/revoke", {
      identity: callOf(SESSION, MCP_PID),
      recipient: CODEX
    })
  );
  const reply = await appendMessageInWorkspace(ws.info, ws.threadId, {
    agentId: CODEX,
    body: "Reply to the mention.",
    role: "architect"
  });
  const stampAfter = await at("/stamp", { agentId: CODEX });
  const confirmAfter = await at("/stamp/confirm", {
    agentId: CODEX,
    messageId: reply.id,
    reservation: `${message.id}:${CODEX}`
  });

  assert.deepEqual(
    [enroll.decision, confirmed.decision, armed.decision, granted.decision],
    ["enrolled", "confirmed", "armed", "granted"]
  );
  assert.equal(typeof armed.waitId, "string");
  assert.equal(stamped.decision, "stamp");
  assert.equal(revoked.decision, "revoked");
  assert.deepEqual(
    [stampAfter.status, parse(stampAfter).reason],
    [409, "identity_unverified"]
  );
  assert.deepEqual(
    [confirmAfter.status, parse(confirmAfter).reason],
    [409, "identity_unverified"]
  );
});

test("an unknown wait id holds without a write, a helper without a delegation cannot arm, and a non-Codex call is refused", async (t) => {
  const { daemon, ws, base } = await started(t, TABLE);
  const at = (path: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${path}`, body);
  const message = await appendMessageInWorkspace(ws.info, ws.threadId, {
    agentId: ARCHITECT,
    body: mention(),
    role: "architect"
  });
  const unknown = parse(
    await at("/reservations", {
      messageId: message.id,
      recipient: CODEX,
      runId: "run-1",
      pid: WAITER_PID,
      waitId: "wait-never-armed"
    })
  );
  const plain = parse(await at("/reservations", reservationBody(message.id)));
  const notArmed = await at("/listeners/arm", {
    identity: callOf(HELPER, HELPER_PID),
    recipient: CODEX
  });
  const notCodex = await at("/listeners/enroll", {
    identity: { ...callOf(HELPER, HELPER_PID), client: "claude-code" },
    recipient: CODEX
  });

  assert.equal(unknown.decision, "held");
  assert.equal(plain.decision, "granted");
  assert.deepEqual(
    [notArmed.status, parse(notArmed).reason],
    [409, "delegation_not_live"]
  );
  assert.deepEqual(
    [notCodex.status, parse(notCodex).reason],
    [409, "not_codex"]
  );
});

test("only the slot's session confirms: a helper's confirm of its own enrollment is refused", async (t) => {
  const { daemon, base } = await started(t, TABLE);
  const at = (path: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${path}`, body);
  const enroll = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  const byHelper = await at("/listeners/confirm", {
    identity: callOf(HELPER, HELPER_PID),
    enrollmentId: enroll.enrollmentId
  });

  assert.deepEqual(
    [byHelper.status, parse(byHelper).reason],
    [409, "session_mismatch"]
  );
});

/** The thread's state file as the daemon keeps it on disk. */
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

test("a confirm from another machine is refused with host_mismatch, and the state file does not move", async (t) => {
  const { daemon, ws, base } = await started(t, TABLE);
  const at = (path: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${path}`, body);
  const enroll = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  const before = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);
  const refused = await at("/listeners/confirm", {
    identity: { ...callOf(SESSION, MCP_PID), hostId: "host-2" },
    enrollmentId: enroll.enrollmentId
  });
  const after = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);

  assert.deepEqual(
    [refused.status, parse(refused).reason],
    [409, "host_mismatch"]
  );
  assert.deepEqual(after, before);
});

test("a resumed principal confirms after its slot was released, at the final generation", async (t) => {
  const { daemon, ws, base } = await started(t, TABLE);
  const at = (path: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${path}`, body);
  const key = slotKey({
    workspaceId: ws.info.id,
    threadId: ws.threadId,
    profile: CODEX
  });
  const enroll = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  // A Codex binding released by its owner, the way the daemon keeps a release: no token, and an end instant.
  await patchStateFile<ThreadFile>(
    daemon.dataDir,
    ws.info.id,
    ws.threadId,
    (file) => {
      const binding = file.slots[key] as SessionBinding;
      file.slots[key] = {
        ...binding,
        client: "codex",
        endedAt: new Date().toISOString()
      };
    }
  );
  const confirmed = parse(
    await at("/listeners/confirm", {
      identity: callOf(SESSION, MCP_PID),
      enrollmentId: enroll.enrollmentId
    })
  );
  const next = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);

  assert.equal(confirmed.decision, "confirmed");
  assert.equal(next.slots[key]?.endedAt, undefined);
  assert.equal(
    next.listeners?.delegations[0]?.generation,
    next.slots[key]?.generation
  );
});

test("a confirm of a conversation other than the slot's refuses with session_mismatch and keeps the binding", async (t) => {
  const { daemon, ws, base } = await started(t, TABLE);
  const at = (path: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${path}`, body);
  const key = slotKey({
    workspaceId: ws.info.id,
    threadId: ws.threadId,
    profile: CODEX
  });
  const enroll = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  await patchStateFile<ThreadFile>(
    daemon.dataDir,
    ws.info.id,
    ws.threadId,
    (file) => {
      const binding = file.slots[key] as SessionBinding;
      file.slots[key] = {
        ...binding,
        nativeSessionId: "session-other",
        endedAt: new Date().toISOString()
      };
    }
  );
  const before = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);
  const refused = await at("/listeners/confirm", {
    identity: callOf(SESSION, MCP_PID),
    enrollmentId: enroll.enrollmentId
  });
  const after = await stateFileOf(daemon.dataDir, ws.info.id, ws.threadId);

  assert.deepEqual(
    [refused.status, parse(refused).reason],
    [409, "session_mismatch"]
  );
  assert.deepEqual(after, before);
});
