import assert from "node:assert/strict";
import test from "node:test";
import { IDENTIFIED_LEASE_TTL_MS } from "../src/core/client-identity.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import {
  deriveSlotState,
  type CodexLeaseSource,
  type PresenceSources,
  type SessionBinding
} from "../src/core/session-slots.js";
import type { DaemonLease } from "../src/core/types.js";
import { recordHeartbeat } from "../src/daemon/leases.js";
import { codexLeaseSources } from "../src/daemon/presence-codex.js";
import { createSessionIdentity } from "../src/mcp/session-identity.js";

const NOW = 10_000_000;
const THREAD = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const HOST_START = 5_000;

/** A Codex slot bound to host pid 300, which started at HOST_START on host-a. */
const BOUND: SessionBinding = {
  workspaceId: "ws-1",
  threadId: "thread-1",
  profile: "codex-dev",
  client: "codex",
  nativeSessionId: THREAD,
  hostId: "host-a",
  origin: "adopted",
  generation: 1,
  owner: { clientPid: 300, clientStartedAt: HOST_START },
  boundAt: "2026-11-03T12:00:00.000Z",
  conflicts: []
};

const HOST_ALIVE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 300, ppid: 1, startedAt: HOST_START }]
};
const HOST_ABSENT: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 301, ppid: 1, startedAt: HOST_START }]
};
const PID_REUSED: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 300, ppid: 1, startedAt: 9_000 }]
};
const HOST_UNSTARTED: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 300, ppid: 1 }]
};
const TABLE_DOWN: ProcessTableRead = {
  status: "unavailable",
  reason: "command_failed"
};

const FRESH: CodexLeaseSource = {
  nativeSessionId: THREAD,
  hostPid: 300,
  hostId: "host-a",
  expiresAt: NOW + 10_000
};
const EXPIRED: CodexLeaseSource = { ...FRESH, expiresAt: NOW - 1 };

function sourcesOf(
  overrides: Partial<PresenceSources> & { hostTable?: ProcessTableRead }
): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: HOST_ALIVE,
    codexLeases: [FRESH],
    ...overrides
  };
}

const PRESENCE_ROWS: Array<{
  name: string;
  sources: PresenceSources;
  state: string;
  reason: string;
}> = [
  {
    name: "a fresh identified call with the host alive is present",
    sources: sourcesOf({ codexLeases: [FRESH] }),
    state: "online",
    reason: "identified_call_fresh"
  },
  {
    name: "an expired lease with the host alive is unknown and retained",
    sources: sourcesOf({ codexLeases: [EXPIRED] }),
    state: "unknown",
    reason: "lease_expired_host_alive"
  },
  {
    name: "a host alive with no lease is unknown, not present",
    sources: sourcesOf({ codexLeases: [] }),
    state: "unknown",
    reason: "idle_no_call"
  },
  {
    name: "a host whose pid is absent from the table is gone",
    sources: sourcesOf({ hostTable: HOST_ABSENT, codexLeases: [EXPIRED] }),
    state: "ended",
    reason: "host_gone"
  },
  {
    name: "a host whose pid carries another start is gone, even with a fresh lease",
    sources: sourcesOf({ hostTable: PID_REUSED, codexLeases: [FRESH] }),
    state: "ended",
    reason: "host_gone"
  },
  {
    name: "a host whose start cannot be read is unproven, never ended",
    sources: sourcesOf({ hostTable: HOST_UNSTARTED, codexLeases: [FRESH] }),
    state: "unknown",
    reason: "host_unproven"
  },
  {
    name: "an unreadable table never decides presence",
    sources: sourcesOf({ hostTable: TABLE_DOWN, codexLeases: [FRESH] }),
    state: "unknown",
    reason: "table_unavailable"
  },
  {
    name: "a missing table never decides presence",
    sources: sourcesOf({ hostTable: undefined, codexLeases: [FRESH] }),
    state: "unknown",
    reason: "table_unavailable"
  },
  {
    name: "a session on another host is unknown",
    sources: sourcesOf({ hostId: "host-b", codexLeases: [FRESH] }),
    state: "unknown",
    reason: "other_host"
  },
  {
    name: "a lease from another host process is not this host's proof",
    sources: sourcesOf({
      codexLeases: [{ ...FRESH, hostPid: 999 }]
    }),
    state: "unknown",
    reason: "idle_no_call"
  }
];

for (const row of PRESENCE_ROWS) {
  test(`codex presence: ${row.name}`, () => {
    const slot = deriveSlotState(BOUND, row.sources, NOW);
    assert.deepEqual(
      { state: slot.state, reason: slot.details.reason },
      { state: row.state, reason: row.reason }
    );
  });
}

test("a lapsed Codex association stops being sent, and the slot stays unknown", () => {
  const T0 = Date.parse("2026-11-03T12:00:00.000Z");
  let clock = T0;
  const identity = createSessionIdentity({
    env: {},
    pid: 200,
    ppid: 300,
    hostId: "host-a",
    now: () => new Date(clock).toISOString()
  });
  const leases = new Map<string, DaemonLease>();
  const heartbeatAt = (at: number) => {
    clock = at;
    const heartbeat = identity.heartbeatFields();
    recordHeartbeat(
      leases,
      "mcp-200-codex",
      {
        workspaceId: "ws-1",
        clientType: "mcp",
        ttlMs: IDENTIFIED_LEASE_TTL_MS,
        ...heartbeat
      },
      new Date(at)
    );
    return heartbeat;
  };
  const slotAt = (at: number) => {
    const slot = deriveSlotState(
      BOUND,
      {
        hostId: "host-a",
        agents: { status: "unavailable", reason: "command_failed" },
        mcpLeases: [],
        listening: false,
        hostTable: HOST_ALIVE,
        codexLeases: codexLeaseSources(leases.values(), "ws-1")
      },
      at
    );
    return { state: slot.state, reason: slot.details.reason };
  };

  clock = T0;
  identity.callOf({ threadId: THREAD });
  assert.equal(heartbeatAt(T0 + 1_000).associations.length, 1);
  assert.deepEqual(slotAt(T0 + 1_000), {
    state: "online",
    reason: "identified_call_fresh"
  });

  const lapsedAt = T0 + IDENTIFIED_LEASE_TTL_MS + 1_000;
  assert.deepEqual(heartbeatAt(lapsedAt).associations, []);
  assert.deepEqual(slotAt(lapsedAt), {
    state: "unknown",
    reason: "lease_expired_host_alive"
  });

  leases.delete(`mcp-200-codex#${THREAD}`);
  assert.deepEqual(slotAt(lapsedAt), {
    state: "unknown",
    reason: "idle_no_call"
  });
});

test("a Codex slot never reports busy and never resumes", () => {
  const slot = deriveSlotState(BOUND, sourcesOf({ codexLeases: [FRESH] }), NOW);
  assert.equal(slot.details.busy, false);
  assert.equal(slot.resumedBy, undefined);
});
