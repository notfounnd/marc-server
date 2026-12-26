import assert from "node:assert/strict";
import test from "node:test";
import { POLICY_OFF_REASON } from "../src/daemon/listener-policy.js";
import { HOST, NOW } from "./daemon-session-fixtures.js";
import {
  CLIENT_PID,
  MCP_PID,
  SESSION,
  TREE,
  parse,
  started,
  tableOf
} from "./daemon-activation-reservation-fixtures.js";
import {
  ARCHITECT,
  registered,
  removeWorkspace,
  send,
  startDaemon,
  workspaceWithThread
} from "./daemon-session-http-fixtures.js";

const HELPER = "helper-codex";
const HELPER_PID = 4500;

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

/** A daemon with one workspace and one thread, and no activation policy written: the policy is off. */
async function scenarioWithPolicyOff(t: { after(fn: () => unknown): void }) {
  const daemon = await startDaemon(
    [],
    tableOf({ status: "available", rows: TREE }),
    { now: NOW }
  );
  t.after(() => daemon.close());
  const ws = await workspaceWithThread();
  t.after(() => removeWorkspace(ws.root));
  await registered(daemon, ws.info);
  const base = `/api/workspaces/${ws.info.id}/threads/${ws.threadId}/activation`;
  return { daemon, base };
}

test("with the thread's activation policy off, enroll, confirm and arm are refused with the policy reason", async (t) => {
  const { daemon, base } = await scenarioWithPolicyOff(t);
  const at = (action: string, body: unknown) =>
    send(daemon.baseUrl, "POST", `${base}/listeners/${action}`, body);
  const enroll = await at("enroll", {
    identity: callOf(HELPER, HELPER_PID),
    recipient: ARCHITECT
  });
  const confirm = await at("confirm", {
    identity: callOf(SESSION, MCP_PID),
    enrollmentId: "enrollment-policy-off"
  });
  const arm = await at("arm", {
    identity: callOf(HELPER, HELPER_PID),
    recipient: ARCHITECT
  });
  assert.deepEqual(
    [enroll, confirm, arm].map((reply) => reply.status),
    [409, 409, 409]
  );
  assert.deepEqual(
    [enroll, confirm, arm].map((reply) => parse(reply).reason),
    [POLICY_OFF_REASON, POLICY_OFF_REASON, POLICY_OFF_REASON]
  );
});

test("with the policy off, revoke is not refused by the policy", async (t) => {
  const { daemon, base } = await scenarioWithPolicyOff(t);
  const revoke = await send(
    daemon.baseUrl,
    "POST",
    `${base}/listeners/revoke`,
    {
      identity: callOf(SESSION, MCP_PID),
      recipient: ARCHITECT
    }
  );
  assert.notEqual(parse(revoke).reason, POLICY_OFF_REASON);
});

test("with the policy on, enroll is not refused by the policy reason", async (t) => {
  const { daemon, base } = await started(t);
  const enroll = await send(
    daemon.baseUrl,
    "POST",
    `${base}/listeners/enroll`,
    {
      identity: callOf(HELPER, HELPER_PID),
      recipient: ARCHITECT
    }
  );
  assert.notEqual(parse(enroll).reason, POLICY_OFF_REASON);
});
