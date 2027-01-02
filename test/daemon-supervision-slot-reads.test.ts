import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../src/core/process-table.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import {
  createSessionPresence,
  type PresenceDependencies
} from "../src/daemon/presence.js";
import type { SessionServices } from "../src/daemon/session-views.js";
import { slotFactsOf } from "../src/daemon/supervision-facts.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import { removeWorkspace } from "./daemon-session-http-fixtures.js";
import { waitUntil } from "./wait-until.js";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const RECENT = "2026-12-30T11:59:50.000Z";
const WORKSPACE_ID = "ws-slot-reads";
const THREAD = "thread-slot-reads";
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const HOST_ID = "host-a";
const HOST_PID = 300;
const HOST_START = 5_000;
/** Past the 2 s cache window of every presence read, so a read that outlasts it has expired. */
const LATE_MS = 2_500;
/** The longest the three reads may take to start. A failing run reports the counts it saw. */
const IN_FLIGHT_LIMIT_MS = 2_000;

const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START }]
};
const NO_RESUMES: CodexProcessesRead = { status: "available", resumes: [] };
const FAILED_TABLE: ProcessTableRead = {
  status: "unavailable",
  reason: "command_failed"
};
const FAILED_CODEX = {
  status: "unavailable",
  reason: "command_failed"
} as CodexProcessesRead;

type ReadKind = "agents" | "table" | "codex";
type Reads = Record<ReadKind, number>;
const NO_READS: Reads = { agents: 0, table: 0, codex: 0 };
const ONE_EACH: Reads = { agents: 1, table: 1, codex: 1 };
const TWO_EACH: Reads = { agents: 2, table: 2, codex: 2 };

type Readers = Pick<
  PresenceDependencies,
  "runAgents" | "readProcesses" | "readCodexProcesses"
>;

/** A read that answers only when the test releases it. */
type HeldRead<T> = { promise: Promise<T>; release: () => void };
type HeldReads = {
  agents: HeldRead<string>;
  table: HeldRead<ProcessTableRead>;
  codex: HeldRead<CodexProcessesRead>;
};

function heldReadOf<T>(answer: T): HeldRead<T> {
  let release: () => void = () => undefined;
  const promise = new Promise<T>((done) => {
    release = () => done(answer);
  });
  return { promise, release };
}

function heldReadsOf(): HeldReads {
  return {
    agents: heldReadOf("[]"),
    table: heldReadOf(TABLE),
    codex: heldReadOf(NO_RESUMES)
  };
}

/** Reads that have already answered, so a judgment that uses them never waits. */
function answeredReadsOf(): HeldReads {
  const held = heldReadsOf();
  held.agents.release();
  held.table.release();
  held.codex.release();
  return held;
}

/** The readers that wait for their held reads, and count each call as it starts. */
function readersOf(held: HeldReads, reads: Reads): Readers {
  return {
    runAgents: () => {
      reads.agents += 1;
      return held.agents.promise;
    },
    readProcesses: () => {
      reads.table += 1;
      return held.table.promise;
    },
    readCodexProcesses: () => {
      reads.codex += 1;
      return held.codex.promise;
    }
  };
}

function servicesOf(
  readers: Readers,
  now: () => number = () => NOW
): SessionServices {
  const presence = createSessionPresence({
    hostId: HOST_ID,
    now,
    platform: "win32",
    lockActive: async () => false,
    readClientChain: async () => {
      throw new Error("the client chain is not read by these tests");
    },
    ...readers
  });
  return { presence, leases: new Map() } as unknown as SessionServices;
}

/** A workspace folder that the test removes when it ends. */
async function workspaceOf(t: TestContext): Promise<WorkspaceInfo> {
  const rootPath = await mkdtemp(join(tmpdir(), "marc-slot-reads-"));
  t.after(() => removeWorkspace(rootPath));
  return {
    id: WORKSPACE_ID,
    name: "slot-reads",
    rootPath,
    marcPath: join(rootPath, ".marc")
  };
}

function bindingOf(
  client: SessionBinding["client"],
  profile: string
): SessionBinding {
  return {
    workspaceId: WORKSPACE_ID,
    threadId: THREAD,
    profile,
    client,
    nativeSessionId: NATIVE,
    hostId: HOST_ID,
    origin: "open",
    generation: 1,
    owner: {
      ownerToken: "token-1",
      lastHeartbeatAt: RECENT,
      clientPid: HOST_PID,
      clientStartedAt: HOST_START
    },
    boundAt: RECENT,
    conflicts: []
  } as SessionBinding;
}

const CODEX_BINDING = bindingOf("codex", "codex-dev");
const CLAUDE_BINDING = bindingOf("claude-code", "claude-dev");

/** A thread file with the binding in its slot and no listeners, so the delegated reads stay empty. */
function fileWith(binding: SessionBinding): ThreadFile {
  const key = slotKey({
    workspaceId: WORKSPACE_ID,
    threadId: THREAD,
    profile: binding.profile
  });
  return {
    slots: { [key]: binding },
    listeners: { enrollments: [], delegations: [] }
  } as unknown as ThreadFile;
}

/** One judgment of the Codex slot. */
function judgeCodex(services: SessionServices, workspace: WorkspaceInfo) {
  return slotFactsOf(
    services,
    workspace,
    CODEX_BINDING,
    fileWith(CODEX_BINDING)
  );
}

test("a Codex binding has the agents, host table and command-line reads in flight before any of them ends", async (t) => {
  const workspace = await workspaceOf(t);
  const held = heldReadsOf();
  const reads: Reads = { ...NO_READS };
  const judgment = judgeCodex(servicesOf(readersOf(held, reads)), workspace);
  try {
    await waitUntil(
      () => reads.agents === 1 && reads.table === 1 && reads.codex === 1,
      {
        timeoutMs: IN_FLIGHT_LIMIT_MS,
        describe: () =>
          `the three reads in flight, got ${JSON.stringify(reads)}`
      }
    );
  } finally {
    held.agents.release();
    held.table.release();
    held.codex.release();
  }
  await judgment;
});

test("one judgment of a Codex binding reads each source exactly once", async (t) => {
  const workspace = await workspaceOf(t);
  const reads: Reads = { ...NO_READS };
  await judgeCodex(servicesOf(readersOf(answeredReadsOf(), reads)), workspace);
  assert.deepEqual(reads, ONE_EACH);
});

test("an unbound slot reads neither the host table nor the command-line listing", async (t) => {
  const workspace = await workspaceOf(t);
  const reads: Reads = { ...NO_READS };
  await slotFactsOf(
    servicesOf(readersOf(answeredReadsOf(), reads)),
    workspace,
    undefined,
    {
      slots: {},
      listeners: { enrollments: [], delegations: [] }
    } as unknown as ThreadFile
  );
  assert.deepEqual(reads, NO_READS);
});

test("a Claude binding reads neither the host table nor the command-line listing", async (t) => {
  const workspace = await workspaceOf(t);
  const reads: Reads = { ...NO_READS };
  await slotFactsOf(
    servicesOf(readersOf(answeredReadsOf(), reads)),
    workspace,
    CLAUDE_BINDING,
    fileWith(CLAUDE_BINDING)
  );
  assert.equal(reads.table, 0);
  assert.equal(reads.codex, 0);
});

test("a failed host table or command-line listing gives the same facts as an unavailable reading, without rejecting", async (t) => {
  const workspace = await workspaceOf(t);
  const rejecting = servicesOf({
    runAgents: async () => "[]",
    readProcesses: async () => {
      throw new Error("process table failed");
    },
    readCodexProcesses: async () => {
      throw new Error("command lines failed");
    }
  });
  const unavailable = servicesOf({
    runAgents: async () => "[]",
    readProcesses: async () => FAILED_TABLE,
    readCodexProcesses: async () => FAILED_CODEX
  });

  const fromRejections = await judgeCodex(rejecting, workspace);
  const fromUnavailable = await judgeCodex(unavailable, workspace);

  assert.deepEqual(fromRejections, fromUnavailable);
});

type HeldScenario = {
  name: string;
  held: ReadKind;
  open: readonly ReadKind[];
};

/** Each source in turn is the one that outlasts the cache window; the other two answer at once. */
const HELD_SCENARIOS: readonly HeldScenario[] = [
  { name: "the agents listing", held: "agents", open: ["table", "codex"] },
  { name: "the host table", held: "table", open: ["agents", "codex"] },
  { name: "the command-line listing", held: "codex", open: ["agents", "table"] }
];

for (const scenario of HELD_SCENARIOS) {
  test(`a Codex judgment whose read of ${scenario.name} outlasts the cache window reads each source once`, async (t) => {
    const workspace = await workspaceOf(t);
    let clock = NOW;
    const held = heldReadsOf();
    const reads: Reads = { ...NO_READS };
    const judgment = judgeCodex(
      servicesOf(readersOf(held, reads), () => clock),
      workspace
    );
    clock += LATE_MS;
    for (const kind of scenario.open) held[kind].release();
    held[scenario.held].release();
    await judgment;
    assert.deepEqual(reads, ONE_EACH);
  });
}

test("inside the cache window a second judgment reads nothing, and after it each source is read once more", async (t) => {
  const workspace = await workspaceOf(t);
  let clock = NOW;
  const reads: Reads = { ...NO_READS };
  const services = servicesOf(readersOf(answeredReadsOf(), reads), () => clock);
  await judgeCodex(services, workspace);
  assert.deepEqual(reads, ONE_EACH);
  await judgeCodex(services, workspace);
  assert.deepEqual(reads, ONE_EACH);
  clock += LATE_MS;
  await judgeCodex(services, workspace);
  assert.deepEqual(reads, TWO_EACH);
});
