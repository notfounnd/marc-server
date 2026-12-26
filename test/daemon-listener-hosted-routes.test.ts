import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { registerAgent } from "../src/core/workspace.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import { HOSTED_LISTENING_NEXT } from "../src/daemon/listener-hosted.js";
import { testSocketBase } from "./codex-host-socket-base.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";
import { HOST, NOW, iso } from "./daemon-session-fixtures.js";
import {
  registered,
  removeWorkspace,
  send,
  startDaemon,
  workspaceWithThread,
  type LiveProcess
} from "./daemon-session-http-fixtures.js";
import {
  CLIENT_PID,
  CODEX,
  MCP_PID,
  POLICY_BODY,
  SESSION,
  WAITER_PID,
  parse,
  patchStateFile,
  tableOf
} from "./daemon-activation-reservation-fixtures.js";

const HELPER = "helper-codex";
const HELPER_PID = 4500;

/** The bound client: a live session of the waiter's native session, listed with its start instant. */
const CLIENT: LiveProcess = {
  pid: CLIENT_PID,
  sessionId: SESSION,
  startedAt: 1000
};

/** The process table with the client's start instant, which an enrollment reads for the host. */
const LIVE_TABLE = [
  { pid: WAITER_PID, ppid: CLIENT_PID },
  { pid: CLIENT_PID, ppid: 1, startedAt: 1000 }
];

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

/** The recipient's slot as a hosted Codex session: its owner is the generation of the host that listens. */
function hostedBindingOf(
  workspaceId: string,
  threadId: string
): SessionBinding {
  return {
    workspaceId,
    threadId,
    profile: CODEX,
    client: "codex",
    nativeSessionId: "native-hosted",
    hostId: HOST,
    origin: "supervisor",
    generation: 1,
    owner: { ownerToken: "token-hosted", hostGeneration: 3 },
    boundAt: iso(NOW),
    conflicts: []
  };
}

test("a hosted Codex session that listens refuses enroll, confirm and arm, and writes nothing", async (t) => {
  // The host answers for the workspace: its generation and its channel. Each test step sets what it reports.
  const port: {
    generation: number | undefined;
    channel: { linked: boolean; subscribed: boolean };
  } = { generation: undefined, channel: { linked: true, subscribed: true } };
  let services: CodexHostServices | undefined;
  const daemon = await startDaemon(
    [CLIENT],
    tableOf({ status: "available", rows: LIVE_TABLE }),
    { now: NOW },
    (dataDir) => {
      const real = createDaemonCodexServices(dataDir, {
        socketBase: testSocketBase(dataDir),
        launch: fakeLaunchOf(dataDir),
        copyMode: async () => "remote",
        graceMs: 60_000,
        sweepMs: 60_000
      });
      services = real;
      return {
        ...real,
        generationOf: () => port.generation,
        channelOf: () => port.channel
      };
    }
  );
  t.after(async () => {
    await services?.hosts.shutdown();
    await daemon.close();
  });
  const ws = await workspaceWithThread();
  t.after(() => removeWorkspace(ws.root));
  await registered(daemon, ws.info);
  await registerAgent(ws.root, {
    id: CODEX,
    role: "architect",
    model: "gpt-6.1-sol",
    description: "Codex architect profile for the hosted listener route tests."
  });
  const base = `/api/workspaces/${ws.info.id}/threads/${ws.threadId}/activation`;
  const at = (pathname: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}${pathname}`, body);
  const threadFile = path.join(
    daemon.dataDir,
    "threads",
    ws.info.id,
    `${ws.threadId}.json`
  );
  const policy = await send(
    daemon.baseUrl,
    "PUT",
    `${base}/policy`,
    POLICY_BODY
  );
  assert.equal(policy.status, 200);

  // Without a listening host, the enrollment goes through: the refusal below is caused by the host, not the route.
  const enrolled = parse(
    await at("/listeners/enroll", {
      identity: callOf(HELPER, HELPER_PID),
      recipient: CODEX
    })
  );
  assert.equal(typeof enrolled.enrollmentId, "string");

  // The recipient's slot becomes a hosted Codex session, and the host now listens under the owner's generation.
  await patchStateFile<ThreadFile>(
    daemon.dataDir,
    ws.info.id,
    ws.threadId,
    (file) => {
      file.slots[
        slotKey({
          workspaceId: ws.info.id,
          threadId: ws.threadId,
          profile: CODEX
        })
      ] = hostedBindingOf(ws.info.id, ws.threadId);
    }
  );
  port.generation = 3;
  const before = await fs.readFile(threadFile, "utf8");
  const refusal = {
    decision: "refused",
    reason: "hosted_listening",
    next: HOSTED_LISTENING_NEXT
  };

  const enrollAgain = await at("/listeners/enroll", {
    identity: callOf(HELPER, HELPER_PID),
    recipient: CODEX
  });
  assert.equal(enrollAgain.status, 409);
  assert.deepEqual(parse(enrollAgain), refusal);
  assert.equal(await fs.readFile(threadFile, "utf8"), before);

  const confirm = await at("/listeners/confirm", {
    identity: callOf(SESSION, MCP_PID),
    enrollmentId: enrolled.enrollmentId
  });
  assert.equal(confirm.status, 409);
  assert.deepEqual(parse(confirm), refusal);
  assert.equal(await fs.readFile(threadFile, "utf8"), before);

  const arm = await at("/listeners/arm", {
    identity: callOf(HELPER, HELPER_PID),
    recipient: CODEX
  });
  assert.equal(arm.status, 409);
  assert.deepEqual(parse(arm), refusal);
  assert.equal(await fs.readFile(threadFile, "utf8"), before);

  // Control: once the host stops listening, the same confirm is no longer refused for the hosted reason.
  port.generation = undefined;
  const released = parse(
    await at("/listeners/confirm", {
      identity: callOf(SESSION, MCP_PID),
      enrollmentId: enrolled.enrollmentId
    })
  );
  assert.notEqual(released.reason, "hosted_listening");
});
