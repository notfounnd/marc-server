import assert from "node:assert/strict";
import test from "node:test";
import type { ProcessTableRead } from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  BindingOwner,
  HostedSource,
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";
import { remoteCopyAllowed } from "../src/daemon/session-launch.js";

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const HOST_PID = 300;
const HOST_START = 5_000;
const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START }]
};
const OWNER: BindingOwner = {
  clientPid: HOST_PID,
  clientStartedAt: HOST_START,
  hostGeneration: 3
};
const HOSTED: HostedSource = {
  generation: 3,
  identity: { pid: HOST_PID, startedAt: HOST_START },
  listening: false
};

function bindingOf(nativeSessionId: string): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: `thread-${nativeSessionId}`,
    profile: "codex-dev",
    client: "codex",
    nativeSessionId,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner: OWNER,
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: []
  };
}

function sourcesOf(hosted: HostedSource): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: TABLE,
    codexLeases: [],
    hosted
  };
}

/**
 * Two hosted sessions of one host. The host's busy fact is per native session: only the one with a running turn is
 * busy. Both keep the hosted reason, and both keep their remote copy, because the busy fact does not change either.
 */
test("two hosted sessions of one host: only the one with a turn running is busy, and both stay hosted and copyable", () => {
  const busy = deriveCodexSlotState(
    bindingOf("native-a"),
    sourcesOf({ ...HOSTED, busy: true }),
    NOW
  );
  const idle = deriveCodexSlotState(
    bindingOf("native-b"),
    sourcesOf({ ...HOSTED, busy: false }),
    NOW
  );
  assert.equal(busy.state, "online");
  assert.equal(busy.details.reason, "hosted_idle");
  assert.equal(busy.details.busy, true);
  assert.equal(idle.state, "online");
  assert.equal(idle.details.reason, "hosted_idle");
  assert.equal(idle.details.busy, false);
  assert.equal(remoteCopyAllowed(busy), true);
  assert.equal(remoteCopyAllowed(idle), true);
});

test("a busy hosted session with a live listener keeps listening_hosted and its remote copy", () => {
  const slot = deriveCodexSlotState(
    bindingOf("native-a"),
    sourcesOf({ ...HOSTED, listening: true, busy: true }),
    NOW
  );
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "listening_hosted");
  assert.equal(slot.details.busy, true);
  assert.equal(remoteCopyAllowed(slot), true);
});

test("an absent busy fact means no turn is known, so the hosted session is not busy", () => {
  const slot = deriveCodexSlotState(
    bindingOf("native-a"),
    sourcesOf(HOSTED),
    NOW
  );
  assert.equal(slot.details.reason, "hosted_idle");
  assert.equal(slot.details.busy, false);
});
