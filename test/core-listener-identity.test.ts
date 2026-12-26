import assert from "node:assert/strict";
import test from "node:test";
import {
  delegatedCheckOf,
  type DelegatedFacts,
  type DelegatedMode
} from "../src/core/listener-identity.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import type { IdentityCheck } from "../src/core/waiter-identity.js";

const PRINCIPAL = "session-codex";
const HOST_PID = 4100;
const HOST_START = 1000;
const WAITER_PID = 4200;
const NOW = Date.parse("2026-11-14T12:00:00.000Z");

const LIVE_TABLE: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: WAITER_PID, ppid: HOST_PID },
    { pid: HOST_PID, ppid: 1, startedAt: HOST_START }
  ]
};

const BINDING = {
  nativeSessionId: PRINCIPAL,
  generation: 1,
  owner: { clientPid: HOST_PID, clientStartedAt: HOST_START }
} as SessionBinding;

const LIVE_FACTS: DelegatedFacts = {
  pid: WAITER_PID,
  holder: PRINCIPAL,
  delegation: {
    principalSessionId: PRINCIPAL,
    generation: 1,
    hostPid: HOST_PID,
    hostStartedAt: HOST_START,
    expiresAt: "2026-11-15T12:00:00.000Z"
  },
  binding: BINDING,
  table: LIVE_TABLE,
  nowMs: NOW
};

const CASES: ReadonlyArray<{
  name: string;
  mode: DelegatedMode;
  facts: Partial<DelegatedFacts>;
  expected: IdentityCheck;
}> = [
  {
    name: "a live waiter under its host verifies",
    mode: "waiter",
    facts: {},
    expected: "verified"
  },
  {
    name: "a waiter without a pid has no pid",
    mode: "waiter",
    facts: { pid: undefined },
    expected: "no_pid"
  },
  {
    name: "a missing binding has no binding",
    mode: "waiter",
    facts: { binding: undefined },
    expected: "no_binding"
  },
  {
    name: "a missing delegation has no binding",
    mode: "waiter",
    facts: { delegation: undefined },
    expected: "no_binding"
  },
  {
    name: "an old generation has no binding",
    mode: "waiter",
    facts: { binding: { ...BINDING, generation: 2 } as SessionBinding },
    expected: "no_binding"
  },
  {
    name: "an expired delegation has no binding",
    mode: "waiter",
    facts: { nowMs: NOW + 25 * 60 * 60_000 },
    expected: "no_binding"
  },
  {
    name: "another holder is a session mismatch",
    mode: "waiter",
    facts: { holder: "session-other" },
    expected: "session_mismatch"
  },
  {
    name: "an unreadable table is refused",
    mode: "waiter",
    facts: { table: { status: "unavailable", reason: "ps_failed" } },
    expected: "process_table_unavailable"
  },
  {
    name: "a waiter outside its host is not a descendant",
    mode: "waiter",
    facts: {
      table: {
        status: "available",
        rows: [
          { pid: WAITER_PID, ppid: 9999 },
          { pid: HOST_PID, ppid: 1, startedAt: HOST_START }
        ]
      }
    },
    expected: "not_descendant"
  },
  {
    name: "a reused host pid has another start",
    mode: "waiter",
    facts: {
      table: {
        status: "available",
        rows: [
          { pid: WAITER_PID, ppid: HOST_PID },
          { pid: HOST_PID, ppid: 1, startedAt: HOST_START + 1 }
        ]
      }
    },
    expected: "start_mismatch"
  },
  {
    name: "a dead host has no start",
    mode: "waiter",
    facts: {
      table: {
        status: "available",
        rows: [{ pid: WAITER_PID, ppid: HOST_PID }]
      }
    },
    expected: "start_mismatch"
  },
  {
    name: "a grant has no waiter, so it needs no pid",
    mode: "grant",
    facts: { pid: undefined },
    expected: "verified"
  },
  {
    name: "a grant with a dead host is refused by its start",
    mode: "grant",
    facts: { pid: undefined, table: { status: "available", rows: [] } },
    expected: "start_mismatch"
  },
  {
    name: "a grant with its delegation revoked has no binding",
    mode: "grant",
    facts: { delegation: undefined },
    expected: "no_binding"
  }
];

for (const item of CASES) {
  test(`delegated identity: ${item.name}`, () => {
    const facts: DelegatedFacts = { ...LIVE_FACTS, ...item.facts };
    assert.equal(delegatedCheckOf(item.mode, facts), item.expected);
  });
}
