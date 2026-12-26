import assert from "node:assert/strict";
import test from "node:test";
import type { ProcessTableRead } from "../src/core/process-table.js";
import {
  slotKey,
  type ObserveInput,
  type RegistryFile,
  type SlotKey
} from "../src/core/session-slots.js";
import { resolveCodexIdentity } from "../src/daemon/presence-codex.js";
import { isRegistryFile } from "../src/daemon/session-file.js";
import {
  observationView,
  planObservation
} from "../src/daemon/session-observation.js";
import {
  commitObservation,
  type ActionContext
} from "../src/daemon/session-transitions.js";

const NOW_ISO = "2026-11-03T12:00:00.000Z";
const THREAD = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const SLOT: SlotKey = {
  workspaceId: "ws-1",
  threadId: "thread-1",
  profile: "codex-dev"
};
const HOST_TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 300, ppid: 1, startedAt: 5_000 }]
};
const HOST_WITHOUT_START: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 300, ppid: 1 }]
};
/** The MCP process is the child of the Codex host, pid 300. */
const CODEX_CALL = {
  nativeSessionId: THREAD,
  pid: 200,
  ppid: 300,
  hostId: "host-a"
};

test("the host of a Codex call is its parent, and its start comes from the operating system table", () => {
  const identity = resolveCodexIdentity(HOST_TABLE, CODEX_CALL);
  assert.deepEqual(
    {
      client: identity.client,
      clientPid: identity.clientPid,
      clientStartedAt: identity.clientStartedAt
    },
    { client: "codex", clientPid: 300, clientStartedAt: 5_000 }
  );
});

test("a Codex host whose start cannot be read stays unverified", () => {
  const identity = resolveCodexIdentity(HOST_WITHOUT_START, CODEX_CALL);
  assert.equal(identity.clientStartedAt, undefined);
});

test("a Codex host missing from the table stays unverified", () => {
  const identity = resolveCodexIdentity(
    { status: "unavailable", reason: "command_failed" },
    CODEX_CALL
  );
  assert.equal(identity.clientStartedAt, undefined);
});

test("a verified Codex call adopts the slot with the host as owner, and the registry validates it", () => {
  const input: ObserveInput = {
    slot: SLOT,
    role: "codex-software-architect",
    observedAt: NOW_ISO,
    identity: resolveCodexIdentity(HOST_TABLE, CODEX_CALL)
  };
  const key = slotKey(SLOT);
  const plan = planObservation(
    undefined,
    input,
    observationView(undefined, input.identity)
  );
  const context: ActionContext = {
    file: { version: 1, generation: 0, slots: {} },
    key,
    slot: SLOT,
    current: undefined,
    input,
    now: NOW_ISO
  };
  const commit = commitObservation(plan, context);
  const binding = commit.file?.slots[key];

  assert.equal(plan, "adopt");
  assert.equal(commit.result.decision, "adopted");
  assert.deepEqual(
    {
      client: binding?.client,
      owner: binding?.owner,
      hostId: binding?.hostId,
      nativeSessionId: binding?.nativeSessionId
    },
    {
      client: "codex",
      owner: { clientPid: 300, clientStartedAt: 5_000 },
      hostId: "host-a",
      nativeSessionId: THREAD
    }
  );
  assert.equal(isRegistryFile(commit.file), true);
});

test("an unverified Codex call writes nothing on a free slot", () => {
  const input: ObserveInput = {
    slot: SLOT,
    role: "codex-software-architect",
    observedAt: NOW_ISO,
    identity: resolveCodexIdentity(HOST_WITHOUT_START, CODEX_CALL)
  };
  const plan = planObservation(
    undefined,
    input,
    observationView(undefined, input.identity)
  );
  assert.equal(plan, "unverified");
});

test("the registry validator rejects a client it does not know", () => {
  const file: RegistryFile = {
    version: 1,
    generation: 1,
    slots: {
      [slotKey(SLOT)]: {
        workspaceId: "ws-1",
        threadId: "thread-1",
        profile: "codex-dev",
        client: "gemini" as unknown as "codex",
        nativeSessionId: THREAD,
        hostId: "host-a",
        origin: "adopted",
        generation: 1,
        owner: { clientPid: 300, clientStartedAt: 5_000 },
        boundAt: NOW_ISO,
        conflicts: []
      }
    }
  };
  assert.equal(isRegistryFile(file), false);
});
