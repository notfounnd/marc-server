import assert from "node:assert/strict";
import test from "node:test";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../src/core/process-table.js";
import {
  slotKey,
  type PresenceSources,
  type SessionBinding,
  type SlotState
} from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import {
  verifyIdentityIn,
  type IdentityDeps
} from "../src/daemon/activation-agent-advance.js";
import type { RegistryView } from "../src/daemon/session-file.js";
import {
  HOST_TABLE_CACHE_MS,
  createSessionPresence,
  type ObservedIdentity
} from "../src/daemon/presence.js";
import {
  deriveStateOf,
  type SessionServices
} from "../src/daemon/session-views.js";

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const RECENT = "2026-11-18T11:59:50.000Z";
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const HOST_PID = 300;
const HOST_START = 5_000;
const WORKSPACE: WorkspaceInfo = {
  id: "ws-1",
  rootPath: "C:/unused"
} as WorkspaceInfo;
const THREAD = "thread-1";
const PROFILE = "codex-dev";

const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START }]
};
const NO_RESUMES: CodexProcessesRead = { status: "available", resumes: [] };
const UNREADABLE: CodexProcessesRead = {
  status: "unavailable",
  reason: "command_line_unreadable"
};

function bindingOf(owner: SessionBinding["owner"]): SessionBinding {
  return {
    workspaceId: WORKSPACE.id,
    threadId: THREAD,
    profile: PROFILE,
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner,
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: []
  };
}

/** A supervised turn: its token, its heartbeat, and its live process. */
const RUNNING = bindingOf({
  ownerToken: "token-1",
  lastHeartbeatAt: RECENT,
  clientPid: HOST_PID,
  clientStartedAt: HOST_START
});
/** A session whose owner ended and holds no token. */
const RELEASED: SessionBinding = {
  ...bindingOf({}),
  endedAt: "2026-11-18T11:30:00.000Z"
};

function sourcesOf(): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: TABLE,
    codexLeases: []
  };
}

test("the command-line listing is read once per cache window, and again after it", async () => {
  let clock = 1_000_000;
  let reads = 0;
  const presence = createSessionPresence({
    hostId: "host-a",
    now: () => clock,
    readCodexProcesses: async (): Promise<CodexProcessesRead> => {
      reads += 1;
      return NO_RESUMES;
    }
  });
  await presence.codexProcesses();
  await presence.codexProcesses();
  assert.equal(reads, 1);
  clock += HOST_TABLE_CACHE_MS;
  await presence.codexProcesses();
  assert.equal(reads, 2);
});

/** Services with only the presence the derivation reads: its clock and the command-line listing. */
function servicesReading(
  read: () => CodexProcessesRead | Promise<CodexProcessesRead>
): SessionServices {
  return {
    presence: {
      now: () => NOW,
      codexProcesses: async () => read()
    }
  } as unknown as SessionServices;
}

test("the command lines are listed only for a Codex slot that would otherwise be free", async () => {
  let reads = 0;
  const services = servicesReading(() => {
    reads += 1;
    return NO_RESUMES;
  });
  const busy = await deriveStateOf(services, RUNNING, sourcesOf());
  assert.equal(busy.state, "online");
  assert.equal(reads, 0);
  const free = await deriveStateOf(services, RELEASED, sourcesOf());
  assert.equal(free.state, "ended");
  assert.equal(reads, 1);
});

test("a free Codex slot whose command lines cannot be read is unknown, never free", async () => {
  const slot = await deriveStateOf(
    servicesReading(() => UNREADABLE),
    RELEASED,
    sourcesOf()
  );
  assert.equal(slot.state, "unknown");
  assert.equal(slot.details.reason, "command_line_unreadable");
});

test("a Claude slot is never listed for command lines", async () => {
  let reads = 0;
  const services = servicesReading(() => {
    reads += 1;
    return NO_RESUMES;
  });
  const claude: SessionBinding = { ...RELEASED, client: "claude-code" };
  const slot = await deriveStateOf(services, claude, sourcesOf());
  assert.equal(slot.details.reason, "agents_unavailable");
  assert.equal(reads, 0);
});

const IDENTITY: ObservedIdentity = {
  client: "codex",
  nativeSessionId: NATIVE,
  pid: 1,
  ppid: HOST_PID,
  hostId: "host-a"
};

/** A registry with one bound Codex slot, a resolved identity of its owner, and the state the probe reports. */
function identityDepsOf(
  state: SlotState,
  binding: SessionBinding
): IdentityDeps {
  const key = slotKey({
    workspaceId: WORKSPACE.id,
    threadId: THREAD,
    profile: PROFILE
  });
  return {
    resolve: async () => ({
      client: "codex",
      nativeSessionId: NATIVE,
      clientPid: HOST_PID,
      clientStartedAt: HOST_START,
      hostId: "host-a"
    }),
    read: async () =>
      ({
        status: "ready",
        file: { version: 1, generation: 1, slots: { [key]: binding } }
      }) as unknown as RegistryView,
    probe: async () => state
  };
}

const IDENTITY_ROWS: Array<{
  name: string;
  state: SlotState;
  expected: boolean;
}> = [
  {
    name: "a fresh identified call verifies the identity",
    state: { state: "online", details: detailsOf("identified_call_fresh") },
    expected: true
  },
  {
    name: "a native resume does not verify the identity",
    state: { state: "online", details: detailsOf("resume_process_found") },
    expected: false
  },
  {
    name: "a verified listener does not verify the identity",
    state: { state: "online", details: detailsOf("listening_delegated") },
    expected: false
  },
  {
    name: "a running turn does not verify the identity",
    state: { state: "online", details: detailsOf("turn_running") },
    expected: false
  },
  {
    name: "an idle Codex slot does not verify the identity",
    state: { state: "unknown", details: detailsOf("idle_no_call") },
    expected: false
  }
];

function detailsOf(reason: string): SlotState["details"] {
  return { busy: false, listening: false, reason, pastConflict: false };
}

for (const row of IDENTITY_ROWS) {
  test(`identity gate for a Codex slot: ${row.name}`, async () => {
    const verified = await verifyIdentityIn(
      identityDepsOf(
        row.state,
        bindingOf({ clientPid: HOST_PID, clientStartedAt: HOST_START })
      ),
      WORKSPACE,
      THREAD,
      PROFILE,
      IDENTITY
    );
    assert.equal(verified, row.expected);
  });
}
