import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { ProcessTableRead } from "../src/core/process-table.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import { slotKey } from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import {
  waitHashOf,
  type ListenerDelegation
} from "../src/daemon/listener-file.js";
import { delegatedListeningFor } from "../src/daemon/listener-verify.js";
import {
  createSessionPresence,
  LISTENING_STALE_MS
} from "../src/daemon/presence.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  bindingOf,
  CODEX,
  HOST_ID,
  HOST_PID,
  HOST_START,
  LIVE_TABLE,
  NOW,
  PRINCIPAL,
  THREAD
} from "./daemon-listener-step-fixtures.js";

const WAIT_ID = "wait-id-delegated-listening";
const OLDER_WAIT_ID = "wait-id-older-delegation";
const WORKSPACE = { id: "ws", rootPath: "C:\\marc-test-root" } as WorkspaceInfo;
const SLOT_KEY = slotKey({
  workspaceId: "ws",
  threadId: THREAD,
  profile: CODEX
});

/** The waiter's lock, named from a wait id the way the waiter names it. */
function lockOf(waitId: string): string {
  const digest = createHash("sha256").update(waitId).digest("hex");
  return `wait:${THREAD}:delegated:${digest.slice(0, 16)}`;
}

const LIVE = lockOf(WAIT_ID);
const OLDER = lockOf(OLDER_WAIT_ID);

function delegationOf(
  overrides: Partial<ListenerDelegation> = {}
): ListenerDelegation {
  return {
    principalSessionId: PRINCIPAL,
    helperSessionId: "helper-session-a",
    recipient: CODEX,
    hostId: HOST_ID,
    hostPid: HOST_PID,
    hostStartedAt: HOST_START,
    generation: 1,
    createdAt: "2026-11-14T11:00:00.000Z",
    expiresAt: new Date(NOW + 60 * 60_000).toISOString(),
    waitHash: waitHashOf(WAIT_ID),
    ...overrides
  };
}

function fileOf(
  delegations: ListenerDelegation[],
  slots: Record<string, SessionBinding>
): ThreadFile {
  return {
    version: 1,
    generation: 0,
    slots,
    createdAt: "2026-11-14T11:00:00.000Z",
    listeners: { enrollments: [], delegations }
  } as ThreadFile;
}

/**
 * Each row names the delegations, the slot, the process table of the host, and the waiter locks that are
 * open. The expected lock reads are the locks the judgment asks for, in order, so a row proves when the
 * table and the locks are consulted, not only the answer.
 */
const ROWS: ReadonlyArray<{
  name: string;
  file: ThreadFile;
  table: ProcessTableRead;
  openLocks: string[];
  expected: boolean;
  lockReads: string[];
}> = [
  {
    name: "a live delegation whose waiter's lock is open",
    file: fileOf([delegationOf()], { [SLOT_KEY]: bindingOf() }),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: true,
    lockReads: [LIVE]
  },
  {
    name: "a revoked delegation, which has no record, even with the lock open",
    file: fileOf([], { [SLOT_KEY]: bindingOf() }),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  },
  {
    name: "a delegation of a previous slot generation",
    file: fileOf([delegationOf()], {
      [SLOT_KEY]: bindingOf({ generation: 2 })
    }),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  },
  {
    name: "an expired delegation",
    file: fileOf(
      [delegationOf({ expiresAt: new Date(NOW - 1).toISOString() })],
      { [SLOT_KEY]: bindingOf() }
    ),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  },
  {
    name: "an older expired delegation does not mask the valid one after it",
    file: fileOf(
      [
        delegationOf({
          expiresAt: new Date(NOW - 1).toISOString(),
          waitHash: waitHashOf(OLDER_WAIT_ID)
        }),
        delegationOf()
      ],
      { [SLOT_KEY]: bindingOf() }
    ),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: true,
    lockReads: [LIVE]
  },
  {
    name: "an older delegation whose lock is closed does not mask the valid one after it",
    file: fileOf(
      [delegationOf({ waitHash: waitHashOf(OLDER_WAIT_ID) }), delegationOf()],
      { [SLOT_KEY]: bindingOf() }
    ),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: true,
    lockReads: [OLDER, LIVE]
  },
  {
    name: "a host whose start differs in the process table",
    file: fileOf([delegationOf()], { [SLOT_KEY]: bindingOf() }),
    table: {
      status: "available",
      rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START + 1 }]
    },
    openLocks: [LIVE],
    expected: false,
    lockReads: [LIVE]
  },
  {
    name: "an unreadable process table",
    file: fileOf([delegationOf()], { [SLOT_KEY]: bindingOf() }),
    table: { status: "unavailable", reason: "command_failed" },
    openLocks: [LIVE],
    expected: false,
    lockReads: [LIVE]
  },
  {
    name: "a delegation made on another host",
    file: fileOf([delegationOf({ hostId: "host-2" })], {
      [SLOT_KEY]: bindingOf()
    }),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  },
  {
    name: "a delegation of a principal other than the slot's session",
    file: fileOf([delegationOf({ principalSessionId: "session-other" })], {
      [SLOT_KEY]: bindingOf()
    }),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  },
  {
    name: "a delegation without a stored wait hash",
    file: fileOf([delegationOf({ waitHash: undefined })], {
      [SLOT_KEY]: bindingOf()
    }),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  },
  {
    name: "the waiter's lock absent or stale, which reads as inactive",
    file: fileOf([delegationOf()], { [SLOT_KEY]: bindingOf() }),
    table: LIVE_TABLE,
    openLocks: [],
    expected: false,
    lockReads: [LIVE]
  },
  {
    name: "no binding for the recipient",
    file: fileOf([delegationOf()], {}),
    table: LIVE_TABLE,
    openLocks: [LIVE],
    expected: false,
    lockReads: []
  }
];

for (const row of ROWS) {
  test(`delegated listening is verified only by the strict evidence: ${row.name}`, async () => {
    const reads: string[] = [];
    const presence = createSessionPresence({
      hostId: HOST_ID,
      now: () => NOW,
      readProcesses: async () => row.table,
      lockActive: async (_marcPath, resource, staleAfterMs) => {
        reads.push(resource);
        assert.equal(staleAfterMs, LISTENING_STALE_MS);
        return row.openLocks.includes(resource);
      }
    });
    const listening = await delegatedListeningFor(
      { presence },
      WORKSPACE,
      THREAD,
      row.file,
      CODEX
    );
    assert.equal(listening, row.expected);
    assert.deepEqual(reads, row.lockReads);
  });
}
