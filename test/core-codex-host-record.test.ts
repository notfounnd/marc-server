import assert from "node:assert/strict";
import test from "node:test";
import {
  HOST_RECORD_VERSION,
  orphanDecision,
  parseHostRecord,
  serializeHostRecord,
  type HostRecord,
  type OrphanDecision
} from "../src/core/codex-host-record.js";
import type { ProcessTableRead } from "../src/core/process-table.js";

const BASE: HostRecord = {
  version: HOST_RECORD_VERSION,
  workspaceKey: "0123456789abcdef",
  generation: 2,
  endpoint: "C:/state/codex-host/0123456789abcdef/app.sock"
};

const LIVE: HostRecord = { ...BASE, host: { pid: 4321, startedAt: 7_000 } };

test("a record with no host parses back unchanged", () => {
  assert.deepEqual(
    parseHostRecord(JSON.parse(serializeHostRecord(BASE))),
    BASE
  );
});

test("a record with its host parses back unchanged", () => {
  assert.deepEqual(
    parseHostRecord(JSON.parse(serializeHostRecord(LIVE))),
    LIVE
  );
});

const UNREADABLE_CASES = [
  { name: "a missing value", value: undefined },
  { name: "a list", value: [BASE] },
  { name: "another format version", value: { ...BASE, version: 2 } },
  {
    name: "a generation that is not a count",
    value: { ...BASE, generation: -1 }
  },
  {
    name: "a host pid of 1",
    value: { ...BASE, host: { pid: 1, startedAt: 7 } }
  },
  {
    name: "a host without its start instant",
    value: { ...BASE, host: { pid: 9 } }
  },
  { name: "a host that is not an object", value: { ...BASE, host: 9 } },
  { name: "no endpoint", value: { ...BASE, endpoint: undefined } }
];

for (const row of UNREADABLE_CASES) {
  test(`${row.name} is unreadable, never a partial record`, () => {
    assert.equal(parseHostRecord(row.value), undefined);
  });
}

const PROCESS_OF_HOST: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 4321, ppid: 1, startedAt: 7_000 }]
};

const DECISION_CASES: readonly {
  name: string;
  record: HostRecord;
  table: ProcessTableRead;
  expected: OrphanDecision;
}[] = [
  {
    name: "a record with no host has nothing to stop",
    record: BASE,
    table: PROCESS_OF_HOST,
    expected: { status: "none" }
  },
  {
    name: "a table that cannot be read stops nothing",
    record: LIVE,
    table: { status: "unavailable", reason: "fake_unreadable" },
    expected: { status: "unknown", reason: "fake_unreadable" }
  },
  {
    name: "a recorded pid that is no longer listed is stale",
    record: LIVE,
    table: { status: "available", rows: [] },
    expected: { status: "stale" }
  },
  {
    name: "a reused pid with another start instant is stale, never stopped",
    record: LIVE,
    table: {
      status: "available",
      rows: [{ pid: 4321, ppid: 1, startedAt: 9_999 }]
    },
    expected: { status: "stale" }
  },
  {
    name: "a listed pid without its start instant is unknown, never stopped",
    record: LIVE,
    table: { status: "available", rows: [{ pid: 4321, ppid: 1 }] },
    expected: { status: "unknown", reason: "start_unknown" }
  },
  {
    name: "the recorded host with its start instant is stopped",
    record: LIVE,
    table: PROCESS_OF_HOST,
    expected: { status: "stop", pid: 4321 }
  }
];

for (const row of DECISION_CASES) {
  test(`orphan decision: ${row.name}`, () => {
    assert.deepEqual(orphanDecision(row.record, row.table), row.expected);
  });
}
