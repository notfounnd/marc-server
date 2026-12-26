import assert from "node:assert/strict";
import test from "node:test";
import type {
  CodexProcessesRead,
  CodexResumeFact,
  ProcessRow,
  ProcessTableRead
} from "../src/core/process-table.js";
import {
  isFreeState,
  slotKey,
  type PresenceSources,
  type SessionBinding
} from "../src/core/session-slots.js";
import {
  confirmAdoptStep,
  type ConfirmAdoptInput
} from "../src/daemon/listener-confirm.js";
import {
  armStep,
  enrollStep,
  type EnrollFacts
} from "../src/daemon/listener-steps.js";
import type { ResolvedIdentity } from "../src/daemon/presence.js";
import { deriveStateOf } from "../src/daemon/presence-codex.js";
import type { SessionProbe } from "../src/daemon/session-registry.js";
import type { SessionServices } from "../src/daemon/session-views.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  CODEX,
  HELPER_A,
  HOST_ID,
  NOW,
  PRINCIPAL,
  THREAD,
  WAITER_PID,
  armFacts,
  bindingOf,
  bindingsOf,
  fileWith
} from "./daemon-listener-step-fixtures.js";

/*
 * The chain of a real install (Windows, Git Bash, nvm shim): a bash parent, the `codex.exe` shim of nvm, its cmd and node
 * children, and the native `codex.exe` of the package, which is the host of the MCP calls. Both codex.exe carry the same
 * `resume <UUID>`. The chain counts once, by its leaf, which is the native process the principal presents.
 */
const BASH_PID = 4000;
const BASH_START = 1795024100000;
const SHIM_PID = 5860;
const SHIM_START = 1795024180000;
const CMD_PID = 32296;
const CMD_START = 1795024185000;
const NODE_PID = 35424;
const NODE_START = 1795024190000;
const LEAF_PID = 15244;
const LEAF_START = 1795024365415;
const ENROLLMENT = "enrollment-launcher-chain";
const RELEASED_AT = "2026-11-18T11:30:00.000Z";
/** The process that owned the slot before its release. It is not the resumed chain. */
const OLD_PID = 3595;
const OLD_START = 900;
const KEY = slotKey({ workspaceId: "ws", threadId: THREAD, profile: CODEX });

const CHAIN_ROWS: ProcessRow[] = [
  { pid: BASH_PID, ppid: 1, startedAt: BASH_START },
  { pid: SHIM_PID, ppid: BASH_PID, startedAt: SHIM_START },
  { pid: CMD_PID, ppid: SHIM_PID, startedAt: CMD_START },
  { pid: NODE_PID, ppid: CMD_PID, startedAt: NODE_START },
  { pid: LEAF_PID, ppid: NODE_PID, startedAt: LEAF_START },
  { pid: WAITER_PID, ppid: LEAF_PID }
];
const CHAIN: ProcessTableRead = { status: "available", rows: CHAIN_ROWS };

const SHIM_FACT: CodexResumeFact = {
  pid: SHIM_PID,
  startedAt: SHIM_START,
  nativeSessionId: PRINCIPAL
};
const LEAF_FACT: CodexResumeFact = {
  pid: LEAF_PID,
  startedAt: LEAF_START,
  nativeSessionId: PRINCIPAL
};

/** The leaf is not a descendant of the shim: it hangs from a root of its own. */
const UNRELATED: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: BASH_PID, ppid: 1, startedAt: BASH_START },
    { pid: SHIM_PID, ppid: BASH_PID, startedAt: SHIM_START },
    { pid: 9000, ppid: 1, startedAt: 1795024900000 },
    { pid: LEAF_PID, ppid: 9000, startedAt: LEAF_START }
  ]
};

/** A second, complete shim chain of the same session, in its own bash tree. */
const OTHER_SHIM_PID = 6100;
const OTHER_SHIM_START = 1795024600000;
const OTHER_LEAF_PID = 16000;
const OTHER_LEAF_START = 1795024700000;
const TWO_CHAINS: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: BASH_PID, ppid: 1, startedAt: BASH_START },
    { pid: SHIM_PID, ppid: BASH_PID, startedAt: SHIM_START },
    { pid: CMD_PID, ppid: SHIM_PID, startedAt: CMD_START },
    { pid: NODE_PID, ppid: CMD_PID, startedAt: NODE_START },
    { pid: LEAF_PID, ppid: NODE_PID, startedAt: LEAF_START },
    { pid: 4500, ppid: 1, startedAt: 1795024500000 },
    { pid: OTHER_SHIM_PID, ppid: 4500, startedAt: OTHER_SHIM_START },
    { pid: OTHER_LEAF_PID, ppid: OTHER_SHIM_PID, startedAt: OTHER_LEAF_START }
  ]
};

function releasedBinding(): SessionBinding {
  return bindingOf({
    endedAt: RELEASED_AT,
    owner: { clientPid: OLD_PID, clientStartedAt: OLD_START }
  });
}

/** The presence sources of a slot, judged in the given host table. The listing is read by the derivation itself. */
function sourcesOf(table: ProcessTableRead): PresenceSources {
  return {
    hostId: HOST_ID,
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: table,
    codexLeases: []
  };
}

/** The probe of the views and the confirm: the derivation reads the given listing of native resumes, in the given table. */
function probeOf(
  table: ProcessTableRead,
  read: CodexProcessesRead
): SessionProbe {
  const services = {
    presence: { now: () => NOW, codexProcesses: async () => read }
  } as unknown as SessionServices;
  return (binding) => deriveStateOf(services, binding, sourcesOf(table));
}

function readingOf(...resumes: CodexResumeFact[]): CodexProcessesRead {
  return { status: "available", resumes };
}

/** The leaf of the chain, as the daemon resolves the MCP's identity: its parent pid and its start. */
function leafIdentity(): ResolvedIdentity {
  return {
    client: "codex",
    nativeSessionId: PRINCIPAL,
    clientPid: LEAF_PID,
    clientStartedAt: LEAF_START,
    hostId: HOST_ID
  };
}

/** A thread file with the helper enrolled on the leaf host, and the slot released by its old owner. */
function enrolledOnLeaf(): ThreadFile {
  const facts: EnrollFacts = {
    helperSessionId: HELPER_A,
    recipient: CODEX,
    hostId: HOST_ID,
    hostPid: LEAF_PID,
    hostStartedAt: LEAF_START
  };
  const enrolled = enrollStep(
    fileWith(releasedBinding()),
    facts,
    NOW,
    () => ENROLLMENT
  );
  return { ...(enrolled.file as ThreadFile), generation: 1 };
}

function confirmInputOf(
  table: ProcessTableRead,
  read: CodexProcessesRead
): ConfirmAdoptInput {
  return {
    workspaceId: "ws",
    threadId: THREAD,
    enrollmentId: ENROLLMENT,
    principal: leafIdentity(),
    hostId: HOST_ID,
    roleOf: () => "architect",
    probe: probeOf(table, read),
    nowMs: NOW
  };
}

test("a shim chain of codex.exe counts once, by its native leaf, which is the resumed process", async () => {
  const slot = await probeOf(
    CHAIN,
    readingOf(SHIM_FACT, LEAF_FACT)
  )(releasedBinding());
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "resume_process_found");
  assert.deepEqual(slot.resumedBy, {
    pid: LEAF_PID,
    startedAt: LEAF_START,
    sessionId: PRINCIPAL,
    status: ""
  });
  assert.equal(isFreeState(slot.state), false);
});

test("the confirm of the leaf of a shim chain is accepted as a resume, and its listener arms", async () => {
  const step = await confirmAdoptStep(
    enrolledOnLeaf(),
    confirmInputOf(CHAIN, readingOf(SHIM_FACT, LEAF_FACT))
  );
  assert.deepEqual(step.value, { decision: "confirmed" });
  const next = step.file as ThreadFile;
  const binding = next.slots[KEY];
  assert.equal(binding?.generation, 2);
  assert.equal(binding?.endedAt, undefined);
  assert.deepEqual(binding?.owner, {
    clientPid: LEAF_PID,
    clientStartedAt: LEAF_START
  });
  const armed = armStep(
    next,
    armFacts({ ppid: LEAF_PID, table: CHAIN }),
    bindingsOf(next),
    NOW,
    () => "wait-chain"
  );
  assert.deepEqual(armed.value, { decision: "armed", waitId: "wait-chain" });
});

test("a leaf that is not a descendant of the shim is an independent chain: a conflict with no resumedBy", async () => {
  const read = readingOf(SHIM_FACT, LEAF_FACT);
  const slot = await probeOf(UNRELATED, read)(releasedBinding());
  assert.equal(slot.state, "conflict");
  assert.equal(slot.details.reason, "resume_processes_conflict");
  assert.equal(slot.resumedBy, undefined);
  const step = await confirmAdoptStep(
    enrolledOnLeaf(),
    confirmInputOf(UNRELATED, read)
  );
  assert.deepEqual(step.value, { decision: "refused", reason: "conflict" });
});

test("two complete and independent shim chains of one session are a conflict, and neither is chosen", async () => {
  const read = readingOf(
    SHIM_FACT,
    LEAF_FACT,
    {
      pid: OTHER_SHIM_PID,
      startedAt: OTHER_SHIM_START,
      nativeSessionId: PRINCIPAL
    },
    {
      pid: OTHER_LEAF_PID,
      startedAt: OTHER_LEAF_START,
      nativeSessionId: PRINCIPAL
    }
  );
  const slot = await probeOf(TWO_CHAINS, read)(releasedBinding());
  assert.equal(slot.state, "conflict");
  assert.equal(slot.resumedBy, undefined);
  assert.equal(isFreeState(slot.state), false);
});

test("a native whose row the table does not show is never free and never chosen", async () => {
  const withoutLeaf: ProcessTableRead = {
    status: "available",
    rows: CHAIN_ROWS.filter((row) => row.pid !== LEAF_PID)
  };
  const slot = await probeOf(
    withoutLeaf,
    readingOf(SHIM_FACT, LEAF_FACT)
  )(releasedBinding());
  assert.equal(slot.state, "unknown");
  assert.equal(slot.details.reason, "command_line_unreadable");
  assert.equal(slot.resumedBy, undefined);
  assert.equal(isFreeState(slot.state), false);
});
