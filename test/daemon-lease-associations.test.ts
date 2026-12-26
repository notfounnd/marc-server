import assert from "node:assert/strict";
import test from "node:test";
import { IDENTIFIED_LEASE_TTL_MS } from "../src/core/client-identity.js";
import type { DaemonLease } from "../src/core/types.js";
import {
  deleteLeasesOf,
  recordHeartbeat,
  type LeasePayload
} from "../src/daemon/leases.js";

const CLIENT = "mcp-200-aaaa";
const OTHER_CLIENT = "mcp-201-bbbb";
const FIRST = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const SECOND = "01a1db97-ef96-75b0-b0f4-c37202718dae";
const T0 = Date.parse("2026-11-03T12:00:00.000Z");
const TTL = IDENTIFIED_LEASE_TTL_MS;

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function heartbeat(
  associations: unknown[],
  overrides: Partial<LeasePayload> = {}
): LeasePayload {
  return {
    workspaceId: "ws-1",
    clientType: "mcp",
    ttlMs: TTL,
    pid: 200,
    ppid: 300,
    hostId: "host-a",
    associations,
    ...overrides
  };
}

function codexAssociation(
  nativeSessionId: string,
  lastCallAt: number
): Record<string, unknown> {
  return {
    client: "codex",
    nativeSessionId,
    identifiedAt: iso(T0),
    lastCallAt: iso(lastCallAt)
  };
}

test("a Codex session lease expires from its last identified call, not from the heartbeat", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0)]),
    new Date(T0 + 10_000)
  );
  const lease = leases.get(`${CLIENT}#${FIRST}`);
  assert.equal(lease?.expiresAt, iso(T0 + TTL));
});

test("a later heartbeat with no new call does not renew a Codex session lease", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0)]),
    new Date(T0 + 10_000)
  );
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0)]),
    new Date(T0 + 30_000)
  );
  assert.equal(leases.get(`${CLIENT}#${FIRST}`)?.expiresAt, iso(T0 + TTL));
});

test("a Claude Code session lease is renewed by each heartbeat, as before", () => {
  const leases = new Map<string, DaemonLease>();
  const claude = {
    client: "claude-code",
    nativeSessionId: "1111",
    identifiedAt: iso(T0),
    lastCallAt: iso(T0)
  };
  recordHeartbeat(leases, CLIENT, heartbeat([claude]), new Date(T0 + 15_000));
  assert.equal(leases.get(`${CLIENT}#1111`)?.expiresAt, iso(T0 + 15_000 + TTL));
});

test("each native session has its own lease, and no lease changes its session", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0), codexAssociation(SECOND, T0)]),
    new Date(T0)
  );
  const sessions = [FIRST, SECOND].map((id) => leases.get(`${CLIENT}#${id}`));
  assert.deepEqual(
    sessions.map((lease) => [
      lease?.nativeSessionId,
      lease?.client,
      lease?.ppid
    ]),
    [
      [FIRST, "codex", 300],
      [SECOND, "codex", 300]
    ]
  );
});

test("a session lease carries the process facts and the last identified call", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0 + 5_000)]),
    new Date(T0 + 6_000)
  );
  const lease = leases.get(`${CLIENT}#${FIRST}`);
  assert.deepEqual(
    {
      pid: lease?.pid,
      ppid: lease?.ppid,
      hostId: lease?.hostId,
      identifiedAt: lease?.identifiedAt,
      lastCallAt: lease?.lastCallAt
    },
    {
      pid: 200,
      ppid: 300,
      hostId: "host-a",
      identifiedAt: iso(T0),
      lastCallAt: iso(T0 + 5_000)
    }
  );
});

const DROPPED_ASSOCIATIONS: Array<{
  name: string;
  association: Record<string, unknown>;
}> = [
  {
    name: "an unknown client",
    association: { ...codexAssociation(FIRST, T0), client: "gemini" }
  },
  {
    name: "a missing last call",
    association: {
      client: "codex",
      nativeSessionId: FIRST,
      identifiedAt: iso(T0)
    }
  },
  {
    name: "an empty session",
    association: codexAssociation("", T0)
  }
];

for (const row of DROPPED_ASSOCIATIONS) {
  test(`session leases: ${row.name} creates no lease`, () => {
    const leases = new Map<string, DaemonLease>();
    recordHeartbeat(leases, CLIENT, heartbeat([row.association]), new Date(T0));
    assert.deepEqual([...leases.keys()], [CLIENT]);
  });
}

test("process facts that do not validate create no session lease", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0)], { ppid: 0 }),
    new Date(T0)
  );
  assert.deepEqual([...leases.keys()], [CLIENT]);
});

test("the legacy Claude Code heartbeat keeps its identity on the process lease", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    {
      workspaceId: "ws-1",
      clientType: "mcp",
      ttlMs: TTL,
      nativeSessionId: "1111",
      client: "claude-code",
      pid: 200,
      ppid: 100,
      hostId: "host-a",
      identifiedAt: iso(T0)
    },
    new Date(T0)
  );
  assert.deepEqual(
    {
      nativeSessionId: leases.get(CLIENT)?.nativeSessionId,
      expiresAt: leases.get(CLIENT)?.expiresAt
    },
    { nativeSessionId: "1111", expiresAt: iso(T0 + TTL) }
  );
});

test("removing a process removes its own lease and its session leases, and no other process's", () => {
  const leases = new Map<string, DaemonLease>();
  recordHeartbeat(
    leases,
    CLIENT,
    heartbeat([codexAssociation(FIRST, T0)]),
    new Date(T0)
  );
  recordHeartbeat(
    leases,
    OTHER_CLIENT,
    heartbeat([codexAssociation(SECOND, T0)]),
    new Date(T0)
  );
  deleteLeasesOf(leases, CLIENT);
  assert.deepEqual(
    [...leases.keys()],
    [OTHER_CLIENT, `${OTHER_CLIENT}#${SECOND}`]
  );
});
