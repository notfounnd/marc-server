import assert from "node:assert/strict";
import test from "node:test";
import type { ProcessTableRead } from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  CodexLeaseSource,
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";
import { codexLeaseSources } from "../src/daemon/presence-codex.js";
import type { DaemonLease } from "../src/core/types.js";

const NOW = 1_000_000;
const HOST_PID = 100;
const HOST_START = 1_000;
const WORKSPACE = "ws-1";

/** A Codex binding owned by the shared host instance, for one thread. */
function bindingOf(threadId: string, startedAt = HOST_START): SessionBinding {
  return {
    workspaceId: WORKSPACE,
    threadId,
    profile: "codex-architect",
    client: "codex",
    nativeSessionId: threadId,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner: { clientPid: HOST_PID, clientStartedAt: startedAt },
    boundAt: "2026-11-16T00:00:00.000Z",
    conflicts: []
  } as SessionBinding;
}

/** The sources of one judgement: the host table, and the identified leases of the workspace. */
function sourcesOf(
  table: ProcessTableRead,
  leases: CodexLeaseSource[]
): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "not_read" },
    mcpLeases: [],
    listening: false,
    hostTable: table,
    codexLeases: leases
  };
}

function leaseOf(threadId: string, hostStartedAt: number): CodexLeaseSource {
  return {
    nativeSessionId: threadId,
    hostPid: HOST_PID,
    hostId: "host-a",
    expiresAt: NOW + 60_000,
    hostStartedAt
  };
}

const HOST_ALIVE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START }]
};

test("two threads on one shared host have their own identities: a call names only its thread", () => {
  const sources = sourcesOf(HOST_ALIVE, [leaseOf("thread-a", HOST_START)]);
  const first = deriveCodexSlotState(bindingOf("thread-a"), sources, NOW);
  const second = deriveCodexSlotState(bindingOf("thread-b"), sources, NOW);
  assert.equal(first.state, "online");
  assert.equal(first.details.reason, "identified_call_fresh");
  assert.notEqual(second.state, "online");
  assert.equal(second.details.reason, "idle_no_call");
});

test("a lease identified under another instance of the owner's pid never proves the owner present", () => {
  const sources = sourcesOf(HOST_ALIVE, [leaseOf("thread-a", HOST_START + 1)]);
  const state = deriveCodexSlotState(bindingOf("thread-a"), sources, NOW);
  assert.notEqual(state.state, "online");
  assert.equal(state.details.reason, "idle_no_call");
});

test("an old generation is not the owner: its pid now runs another start instant, so the slot has ended", () => {
  const newInstance: ProcessTableRead = {
    status: "available",
    rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START + 5_000 }]
  };
  const sources = sourcesOf(newInstance, [
    leaseOf("thread-a", HOST_START + 5_000)
  ]);
  const state = deriveCodexSlotState(bindingOf("thread-a"), sources, NOW);
  assert.equal(state.state, "ended");
  assert.equal(state.details.reason, "host_gone");
});

function daemonLeaseOf(threadId: string, ppid: number): DaemonLease {
  return {
    client: "codex",
    workspaceId: WORKSPACE,
    nativeSessionId: threadId,
    ppid,
    hostId: "host-a",
    expiresAt: new Date(NOW + 60_000).toISOString()
  } as unknown as DaemonLease;
}

test("the leases of a workspace are stamped with the start instant of their host in the table", () => {
  const leases = [daemonLeaseOf("thread-a", HOST_PID)];
  const stamped = codexLeaseSources(leases, WORKSPACE, HOST_ALIVE);
  assert.equal(stamped[0].hostStartedAt, HOST_START);
});

test("without a readable table the leases carry no instance, and the judgement keeps its earlier rules", () => {
  const leases = [daemonLeaseOf("thread-a", HOST_PID)];
  const unstamped = codexLeaseSources(leases, WORKSPACE, undefined);
  assert.equal(unstamped[0].hostStartedAt, undefined);
});
