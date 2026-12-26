import assert from "node:assert/strict";
import test from "node:test";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import { RESERVATION_TTL_MS, isFreeState } from "../src/core/session-state.js";
import type {
  BindingOwner,
  PresenceSources,
  SessionBinding,
  SlotState
} from "../src/core/session-slots.js";

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const RECENT = "2026-11-18T11:59:50.000Z";
const RELEASED = "2026-11-18T11:30:00.000Z";
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const HOST_PID = 300;
const HOST_START = 5_000;
const OWNER_LIVE: BindingOwner = {
  clientPid: HOST_PID,
  clientStartedAt: HOST_START
};
const TABLE: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: HOST_PID, ppid: 1, startedAt: HOST_START },
    { pid: 4242, ppid: 1, startedAt: 9_000 },
    { pid: 4244, ppid: 1, startedAt: 9_100 }
  ]
};
const NO_RESUMES: CodexProcessesRead = { status: "available", resumes: [] };
const RESUME_ONE: CodexProcessesRead = {
  status: "available",
  resumes: [{ pid: 4242, startedAt: 9_000, nativeSessionId: NATIVE }]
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
};

/** The hosted side of a session: the daemon's host generation, its own process, and its channel. */
const ROWS: Row[] = [
  {
    name: "a hosted session on the current generation with its host alive is online",
    binding: bindingOf({ hostGeneration: 3, ...OWNER_LIVE }),
    sources: sourcesOf({
      hosted: {
        generation: 3,
        identity: { pid: HOST_PID, startedAt: HOST_START },
        listening: false
      }
    }),
    state: "online",
    reason: "hosted_idle"
  },
  {
    name: "a hosted session whose channel listens is online and listening",
    binding: bindingOf({ hostGeneration: 3 }),
    sources: sourcesOf({
      listening: true,
      hosted: {
        generation: 3,
        identity: { pid: HOST_PID, startedAt: HOST_START },
        listening: true
      }
    }),
    state: "online",
    reason: "listening_hosted"
  },
  {
    name: "a hosted session from an earlier generation is never online",
    binding: bindingOf({ hostGeneration: 2 }),
    sources: sourcesOf({
      hosted: {
        generation: 3,
        identity: { pid: HOST_PID, startedAt: HOST_START },
        listening: true
      }
    }),
    state: "unknown",
    reason: "hosted_generation_stale"
  },
  {
    name: "a hosted session whose host identity cannot be read is unproven",
    binding: bindingOf({ hostGeneration: 3 }),
    sources: sourcesOf({ hosted: { generation: 3, listening: false } }),
    state: "unknown",
    reason: "host_unproven"
  },
  {
    name: "a hosted session whose host cannot be seen is unknown, never free",
    binding: bindingOf({ hostGeneration: 3 }),
    sources: sourcesOf({
      hosted: {
        generation: 3,
        identity: { pid: 999, startedAt: HOST_START },
        listening: false
      },
      codexProcesses: NO_RESUMES
    }),
    state: "unknown",
    reason: "host_unproven"
  },
  {
    name: "a hosted session whose host cannot be seen takes a native resume as online",
    binding: bindingOf({ hostGeneration: 3 }),
    sources: sourcesOf({
      hosted: {
        generation: 3,
        identity: { pid: 999, startedAt: HOST_START },
        listening: false
      },
      codexProcesses: RESUME_ONE
    }),
    state: "online",
    reason: "resume_process_found"
  },
  {
    name: "a copy reservation on the current host is hosted, not reserved",
    binding: bindingOf({
      hostGeneration: 3,
      ownerToken: "token-1",
      reservedAt: RECENT
    }),
    sources: sourcesOf({
      hosted: {
        generation: 3,
        identity: { pid: HOST_PID, startedAt: HOST_START },
        listening: false
      }
    }),
    state: "online",
    reason: "hosted_idle"
  }
];

for (const row of ROWS) {
  test(`codex rules, hosted: ${row.name}`, () => {
    const slot = deriveCodexSlotState(row.binding, row.sources, NOW);
    assert.deepEqual(
      { state: slot.state, reason: slot.details.reason },
      { state: row.state, reason: row.reason }
    );
  });
}

test("the reservation window is the one the Claude rules already use", () => {
  assert.equal(RESERVATION_TTL_MS, 45_000);
});

test("a verified listener is reported as listening in the slot's details", () => {
  const slot = deriveCodexSlotState(
    bindingOf(OWNER_LIVE),
    sourcesOf({ delegatedVerified: true, listening: true }),
    NOW
  );
  assert.equal(slot.details.listening, true);
});

test("a supervised turn never grants identity: its reason is not the owner_listed one", () => {
  const slot = deriveCodexSlotState(
    bindingOf({
      ownerToken: "token-1",
      lastHeartbeatAt: RECENT,
      ...OWNER_LIVE
    }),
    sourcesOf(),
    NOW
  );
  assert.notEqual(slot.details.reason, "owner_listed");
});

test("only ended and unbound slots are free: a resume, a conflict or an unknown slot is not", () => {
  const states: SlotState[] = [
    deriveCodexSlotState(
      bindingOf({}, { endedAt: RELEASED }),
      sourcesOf({ codexProcesses: RESUME_ONE }),
      NOW
    ),
    deriveCodexSlotState(
      bindingOf({}, { endedAt: RELEASED }),
      sourcesOf({ codexProcesses: RESUME_TWO }),
      NOW
    ),
    deriveCodexSlotState(
      bindingOf({}, { endedAt: RELEASED }),
      sourcesOf({ codexProcesses: UNREADABLE }),
      NOW
    )
  ];
  const frees = states.map((slot) => isFreeState(slot.state));
  assert.deepEqual(frees, [false, false, false]);
});
