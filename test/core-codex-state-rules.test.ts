import assert from "node:assert/strict";
import test from "node:test";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  BindingOwner,
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const RECENT = "2026-11-18T11:59:50.000Z";
const STALE = "2026-11-18T11:00:00.000Z";
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const OTHER_NATIVE = "019f2a3b-0000-7e4f-8a9b-0c1d2e3f4a5c";
const HOST_PID = 300;
const HOST_START = 5_000;

/** The owner's process and the daemon's host, both alive in this table. */
const TABLE: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: HOST_PID, ppid: 1, startedAt: HOST_START },
    { pid: 4242, ppid: 1, startedAt: 9_000 },
    { pid: 4244, ppid: 1, startedAt: 9_100 }
  ]
};
const TABLE_DOWN: ProcessTableRead = {
  status: "unavailable",
  reason: "command_failed"
};
const PID_REUSED: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1, startedAt: 9_000 }]
};
const PID_ABSENT: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: 301, ppid: 1, startedAt: HOST_START },
    { pid: 4242, ppid: 1, startedAt: 9_000 }
  ]
};
const PID_UNSTARTED: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1 }]
};

const NO_RESUMES: CodexProcessesRead = { status: "available", resumes: [] };
const RESUME_ONE: CodexProcessesRead = {
  status: "available",
  resumes: [{ pid: 4242, startedAt: 9_000, nativeSessionId: NATIVE }]
};
const RESUME_OTHER: CodexProcessesRead = {
  status: "available",
  resumes: [{ pid: 4243, startedAt: 9_000, nativeSessionId: OTHER_NATIVE }]
};
const RESUME_TWO: CodexProcessesRead = {
  status: "available",
  resumes: [
    { pid: 4242, startedAt: 9_000, nativeSessionId: NATIVE },
    { pid: 4244, startedAt: 9_100, nativeSessionId: NATIVE }
  ]
};
const UNREADABLE: CodexProcessesRead = {
  status: "unavailable",
  reason: "command_line_unreadable"
};

const OWNER_LIVE: BindingOwner = {
  clientPid: HOST_PID,
  clientStartedAt: HOST_START
};
const RELEASED = "2026-11-18T11:30:00.000Z";

function bindingOf(
  owner: BindingOwner,
  extra: Partial<SessionBinding> = {}
): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: "thread-1",
    profile: "codex-dev",
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner,
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: [],
    ...extra
  };
}

function sourcesOf(overrides: Partial<PresenceSources> = {}): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: TABLE,
    codexLeases: [],
    ...overrides
  };
}

type Row = {
  name: string;
  binding: SessionBinding;
  sources: PresenceSources;
  state: string;
  reason: string;
  busy?: boolean;
};

const ROWS: Row[] = [
  {
    name: "a released session with no reading keeps the free outcome",
    binding: bindingOf({}, { endedAt: RELEASED }),
    sources: sourcesOf(),
    state: "ended",
    reason: "released"
  },
  {
    name: "a released session with a native resume is online, not free",
    binding: bindingOf({}, { endedAt: RELEASED }),
    sources: sourcesOf({ codexProcesses: RESUME_ONE }),
    state: "online",
    reason: "resume_process_found"
  },
  {
    name: "a resume of another session does not hold this one",
    binding: bindingOf({}, { endedAt: RELEASED }),
    sources: sourcesOf({ codexProcesses: RESUME_OTHER }),
    state: "ended",
    reason: "released"
  },
  {
    name: "an unreadable command line keeps a released session unknown, never free",
    binding: bindingOf({}, { endedAt: RELEASED }),
    sources: sourcesOf({ codexProcesses: UNREADABLE }),
    state: "unknown",
    reason: "command_line_unreadable"
  },
  {
    name: "two native resumes of one session are a conflict, and neither is adopted",
    binding: bindingOf({}, { endedAt: RELEASED }),
    sources: sourcesOf({ codexProcesses: RESUME_TWO }),
    state: "conflict",
    reason: "resume_processes_conflict"
  },
  {
    name: "a released session on another machine is unknown",
    binding: bindingOf({}, { endedAt: RELEASED, hostId: "host-b" }),
    sources: sourcesOf({ codexProcesses: NO_RESUMES }),
    state: "unknown",
    reason: "other_host"
  },
  {
    name: "an unreadable table keeps a released session unknown",
    binding: bindingOf({}, { endedAt: RELEASED }),
    sources: sourcesOf({ hostTable: TABLE_DOWN }),
    state: "unknown",
    reason: "table_unavailable"
  },
  {
    name: "a gone host with no resume process is ended",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({ hostTable: PID_ABSENT, codexProcesses: NO_RESUMES }),
    state: "ended",
    reason: "host_gone"
  },
  {
    name: "a gone host with a native resume is online, not free",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({ hostTable: PID_ABSENT, codexProcesses: RESUME_ONE }),
    state: "online",
    reason: "resume_process_found"
  },
  {
    name: "a reused pid with another start is gone",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({ hostTable: PID_REUSED, codexProcesses: NO_RESUMES }),
    state: "ended",
    reason: "host_gone"
  },
  {
    name: "a host whose start cannot be read is unproven, never ended",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({ hostTable: PID_UNSTARTED }),
    state: "unknown",
    reason: "host_unproven"
  },
  {
    name: "a valid reservation without a pid is reserved before its host is judged",
    binding: bindingOf({ ownerToken: "token-1", reservedAt: RECENT }),
    sources: sourcesOf(),
    state: "reserved",
    reason: "reservation_active"
  },
  {
    name: "an expired reservation without a pid stays unknown, not ended",
    binding: bindingOf({ ownerToken: "token-1", reservedAt: STALE }),
    sources: sourcesOf(),
    state: "unknown",
    reason: "reservation_expired_unproven"
  },
  {
    name: "a supervised turn with its heartbeat and its live process is running",
    binding: bindingOf({
      ownerToken: "token-1",
      lastHeartbeatAt: RECENT,
      ...OWNER_LIVE
    }),
    sources: sourcesOf(),
    state: "online",
    reason: "turn_running",
    busy: true
  },
  {
    name: "an adopted session alive and idle is not a turn",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf(),
    state: "unknown",
    reason: "idle_no_call"
  },
  {
    name: "a claimed reservation with no heartbeat is not a turn",
    binding: bindingOf({
      ownerToken: "token-1",
      reservedAt: RECENT,
      ...OWNER_LIVE
    }),
    sources: sourcesOf(),
    state: "unknown",
    reason: "idle_no_call"
  },
  {
    name: "a verified delegated listener on a live host is online and listening",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({ delegatedVerified: true, listening: true }),
    state: "online",
    reason: "listening_delegated"
  },
  {
    name: "a fresh identified call with the host alive is present",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({
      codexLeases: [
        {
          nativeSessionId: NATIVE,
          hostPid: HOST_PID,
          hostId: "host-a",
          expiresAt: NOW + 10_000
        }
      ]
    }),
    state: "online",
    reason: "identified_call_fresh"
  },
  {
    name: "an expired lease with the host alive is unknown and retained",
    binding: bindingOf(OWNER_LIVE),
    sources: sourcesOf({
      codexLeases: [
        {
          nativeSessionId: NATIVE,
          hostPid: HOST_PID,
          hostId: "host-a",
          expiresAt: NOW - 1
        }
      ]
    }),
    state: "unknown",
    reason: "lease_expired_host_alive"
  }
];

for (const row of ROWS) {
  test(`codex rules: ${row.name}`, () => {
    const slot = deriveCodexSlotState(row.binding, row.sources, NOW);
    assert.deepEqual(
      {
        state: slot.state,
        reason: slot.details.reason,
        busy: slot.details.busy
      },
      { state: row.state, reason: row.reason, busy: row.busy === true }
    );
  });
}
