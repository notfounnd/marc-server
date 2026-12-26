import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { writeThreadPolicy } from "../src/core/activation-policy-store.js";
import type {
  CodexNativeFact,
  CodexProcessesRead
} from "../src/core/process-table.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import {
  QUEUE_LISTENING_NEXT,
  queueListenerRefusalOf
} from "../src/daemon/listener-queue.js";
import type { SessionPresence } from "../src/daemon/presence.js";
import {
  CLOCK_ISO,
  policyFor,
  workspaceInfo
} from "./daemon-thread-state-fixtures.js";

const THREAD = "thread-queue-refusal";
const TUI_PID = 300;
const TUI_START = 5000;

/** The live TUI owner, as the host's table lists it: no resume, so opened by hand. */
const OWNER_ROW: CodexNativeFact = { pid: TUI_PID, startedAt: TUI_START };
const LIVE_READ: CodexProcessesRead = {
  status: "available",
  resumes: [],
  natives: [OWNER_ROW]
};

const BINDING: SessionBinding = {
  workspaceId: "ws-1",
  threadId: THREAD,
  profile: "codex-dev",
  client: "codex",
  nativeSessionId: "native-queue",
  hostId: "host-a",
  origin: "open",
  generation: 1,
  owner: { clientPid: TUI_PID, clientStartedAt: TUI_START },
  boundAt: CLOCK_ISO,
  conflicts: []
};

/** A presence whose host table is empty: the owner or the resume chain decides, not the table's parents. */
function presenceWith(read: CodexProcessesRead): SessionPresence {
  return {
    hostId: "host-a",
    codexProcesses: async () => read,
    hostTable: async () => ({ status: "available", rows: [] })
  } as unknown as SessionPresence;
}

/** A workspace in a temporary folder, whose thread policy is on or off. */
async function withWorkspace(t: TestContext, enabled: boolean) {
  const dataDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-queue-refusal-")
  );
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const info = workspaceInfo(dataDir);
  await writeThreadPolicy(info, THREAD, policyFor("rev-1", enabled));
  return info;
}

test("a TUI open without remote, with its live owner in the table, refuses the listener call with its reason and no file", async (t) => {
  const info = await withWorkspace(t, true);
  const step = await queueListenerRefusalOf(
    presenceWith(LIVE_READ),
    info,
    BINDING,
    false
  );
  assert.deepEqual(step, {
    value: {
      decision: "refused",
      reason: "queue_listening",
      next: QUEUE_LISTENING_NEXT
    }
  });
});

test("a thread whose policy is off lets the listener call go on", async (t) => {
  const info = await withWorkspace(t, false);
  assert.equal(
    await queueListenerRefusalOf(presenceWith(LIVE_READ), info, BINDING, false),
    undefined
  );
});

test("the daemon's own turn holding the slot lets the listener call go on, even with a live TUI owner", async (t) => {
  const info = await withWorkspace(t, true);
  assert.equal(
    await queueListenerRefusalOf(presenceWith(LIVE_READ), info, BINDING, true),
    undefined
  );
});

test("a remote owner is a hosted client, so the queue refusal does not apply", async (t) => {
  const info = await withWorkspace(t, true);
  const remote: CodexProcessesRead = {
    status: "available",
    resumes: [],
    natives: [{ ...OWNER_ROW, remote: "ws://127.0.0.1:4500" }]
  };
  assert.equal(
    await queueListenerRefusalOf(presenceWith(remote), info, BINDING, false),
    undefined
  );
});

test("an unreadable process table lets the listener call go on", async (t) => {
  const info = await withWorkspace(t, true);
  const unreadable: CodexProcessesRead = {
    status: "unavailable",
    reason: "invalid_output"
  };
  assert.equal(
    await queueListenerRefusalOf(
      presenceWith(unreadable),
      info,
      BINDING,
      false
    ),
    undefined
  );
});

test("a binding on another host, or a Claude binding, never gets the queue refusal", async (t) => {
  const info = await withWorkspace(t, true);
  const otherHost: SessionBinding = { ...BINDING, hostId: "host-b" };
  const claude: SessionBinding = { ...BINDING, client: "claude-code" };
  assert.equal(
    await queueListenerRefusalOf(
      presenceWith(LIVE_READ),
      info,
      otherHost,
      false
    ),
    undefined
  );
  assert.equal(
    await queueListenerRefusalOf(presenceWith(LIVE_READ), info, claude, false),
    undefined
  );
});
