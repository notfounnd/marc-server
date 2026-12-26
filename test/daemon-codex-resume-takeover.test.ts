import assert from "node:assert/strict";
import test from "node:test";
import type {
  CodexProcessesRead,
  CodexResumeFact
} from "../src/core/process-table.js";
import {
  isFreeState,
  slotKey,
  type ObserveInput,
  type PresenceSources,
  type SessionBinding,
  type SlotState
} from "../src/core/session-slots.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import {
  observeIn,
  type OperationContext
} from "../src/daemon/session-operations.js";
import type { ThreadStore } from "../src/daemon/thread-store.js";
import {
  confirmAdoptStep,
  type ConfirmAdoptInput
} from "../src/daemon/listener-confirm.js";
import { armStep } from "../src/daemon/listener-steps.js";
import type { ResolvedIdentity } from "../src/daemon/presence.js";
import { deriveStateOf } from "../src/daemon/presence-codex.js";
import {
  observationView,
  planObservation
} from "../src/daemon/session-observation.js";
import type {
  RegistryDependencies,
  SessionProbe
} from "../src/daemon/session-registry.js";
import type { SessionServices } from "../src/daemon/session-views.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  CODEX,
  HELPER_A,
  HOST_ID,
  HOST_PID,
  HOST_START,
  NOW,
  PRINCIPAL,
  THREAD,
  WAITER_PID,
  armFacts,
  bindingOf,
  bindingsOf,
  enrolled,
  fileWith
} from "./daemon-listener-step-fixtures.js";

const ENROLLMENT = "enrollment-resume-takeover";
const RELEASED_AT = "2026-11-18T11:30:00.000Z";
/** The process that owned the slot before its release. It is not the resumed TUI. */
const OLD_PID = 3595;
const OLD_START = 900;
const KEY = slotKey({ workspaceId: "ws", threadId: THREAD, profile: CODEX });
const SLOT = { workspaceId: "ws", threadId: THREAD, profile: CODEX };

function releasedBinding(): SessionBinding {
  return bindingOf({
    endedAt: RELEASED_AT,
    owner: { clientPid: OLD_PID, clientStartedAt: OLD_START }
  });
}

/** A thread file with the helper enrolled, and the slot released by its old owner. */
function releasedFile(): ThreadFile {
  return {
    ...enrolled(fileWith(releasedBinding()), HELPER_A, ENROLLMENT),
    generation: 1
  };
}

/** The command-line listing of the host, with the given native resumes. Only its facts are read. */
function readingOf(...resumes: CodexResumeFact[]): CodexProcessesRead {
  return { status: "available", resumes };
}

function resumeOf(pid: number, startedAt: number): CodexResumeFact {
  return { pid, startedAt, nativeSessionId: PRINCIPAL };
}

function sourcesOf(): PresenceSources {
  return {
    hostId: HOST_ID,
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: {
      status: "available",
      rows: [
        { pid: WAITER_PID, ppid: HOST_PID },
        { pid: HOST_PID, ppid: 1, startedAt: HOST_START },
        { pid: HOST_PID + 1, ppid: 1, startedAt: HOST_START + 5 }
      ]
    },
    codexLeases: []
  };
}

/** The probe of the views and the confirm: the derivation itself, reading the given command-line listing. */
function probeReading(read: CodexProcessesRead): SessionProbe {
  const services = {
    presence: { now: () => NOW, codexProcesses: async () => read }
  } as unknown as SessionServices;
  return (binding) => deriveStateOf(services, binding, sourcesOf());
}

/** The resumed TUI as the daemon resolves its identity: the host process of the MCP and its start. */
function principalOf(pid = HOST_PID, startedAt = HOST_START): ResolvedIdentity {
  return {
    client: "codex",
    nativeSessionId: PRINCIPAL,
    clientPid: pid,
    clientStartedAt: startedAt,
    hostId: HOST_ID
  };
}

function confirmInputOf(
  read: CodexProcessesRead,
  principal: ResolvedIdentity = principalOf()
): ConfirmAdoptInput {
  return {
    workspaceId: "ws",
    threadId: THREAD,
    enrollmentId: ENROLLMENT,
    principal,
    hostId: HOST_ID,
    roleOf: () => "architect",
    probe: probeReading(read),
    nowMs: NOW
  };
}

function observeInputOf(identity: ResolvedIdentity): ObserveInput {
  return {
    slot: SLOT,
    role: "architect",
    observedAt: new Date(NOW).toISOString(),
    identity
  };
}

test("the resumed TUI of a released slot is confirmed as its new owner, and its listener arms", async () => {
  const read = readingOf(resumeOf(HOST_PID, HOST_START));
  const step = await confirmAdoptStep(releasedFile(), confirmInputOf(read));
  assert.deepEqual(step.value, { decision: "confirmed" });
  const next = step.file as ThreadFile;
  const binding = next.slots[KEY];
  assert.equal(binding?.generation, 2);
  assert.equal(binding?.endedAt, undefined);
  assert.deepEqual(binding?.owner, {
    clientPid: HOST_PID,
    clientStartedAt: HOST_START
  });
  const armed = armStep(
    next,
    armFacts(),
    bindingsOf(next),
    NOW,
    () => "wait-resume"
  );
  assert.deepEqual(armed.value, { decision: "armed", waitId: "wait-resume" });
});

/**
 * An in-memory thread store for the observation step: each update runs the step on the stored file and keeps the file
 * the step returns. It is the store's contract, without the disk.
 */
function memoryContextOf(initial: ThreadFile): {
  context: OperationContext;
  read: () => ThreadFile;
} {
  let stored = initial;
  const threads = {
    read: async () => ({ status: "ready", file: stored, exists: true }),
    update: async (
      _scope: unknown,
      step: (file: ThreadFile) => Promise<{ value: unknown; file?: ThreadFile }>
    ) => {
      const result = await step(stored);
      // A step that returns no file leaves the stored one as it is; a returned file is a full replacement.
      stored = { ...stored, ...result.file } as typeof stored;
      return { status: "done", value: result.value };
    }
  } as unknown as ThreadStore;
  const deps = {
    writeAtomic: async () => undefined,
    newSessionId: () => "session-new",
    newOwnerToken: () => "owner-new",
    now: () => new Date(NOW).toISOString()
  } as RegistryDependencies;
  return {
    context: { threads, deps },
    read: () => stored
  };
}

test("a post of the resumed TUI through the observation step takes the released slot as a resume", async () => {
  const memory = memoryContextOf(releasedFile());
  const read = readingOf(resumeOf(HOST_PID, HOST_START));
  const result = await observeIn(
    memory.context,
    observeInputOf(principalOf()),
    probeReading(read)
  );
  assert.deepEqual(result, { decision: "resumed", generation: 2 });
  const binding = memory.read().slots[KEY];
  assert.equal(binding?.endedAt, undefined);
  assert.deepEqual(binding?.owner, {
    clientPid: HOST_PID,
    clientStartedAt: HOST_START
  });
});

test("another process posting through the observation step records a conflict and takes nothing", async () => {
  const memory = memoryContextOf(releasedFile());
  const read = readingOf(resumeOf(HOST_PID, HOST_START));
  const result = await observeIn(
    memory.context,
    observeInputOf(principalOf(HOST_PID + 1, HOST_START)),
    probeReading(read)
  );
  assert.equal(result.decision, "conflict_recorded");
  const binding = memory.read().slots[KEY];
  assert.equal(binding?.generation, 1);
  assert.deepEqual(binding?.owner, {
    clientPid: OLD_PID,
    clientStartedAt: OLD_START
  });
});

test("a post of the resumed TUI observes as a resume, never as a conflict, and the resume is not free", async () => {
  const read = readingOf(resumeOf(HOST_PID, HOST_START));
  const state = await probeReading(read)(releasedBinding());
  assert.equal(state.state, "online");
  assert.equal(state.details.reason, "resume_process_found");
  assert.equal(isFreeState(state.state), false);
  const plan = planObservation(
    releasedBinding(),
    observeInputOf(principalOf()),
    observationView(state, principalOf())
  );
  assert.equal(plan, "resume");
});

test("another process, or the same pid with another start, observes as a conflict and writes nothing", async () => {
  const read = readingOf(resumeOf(HOST_PID, HOST_START));
  const state = await probeReading(read)(releasedBinding());
  const others = [
    principalOf(HOST_PID + 1, HOST_START),
    principalOf(HOST_PID, HOST_START + 1)
  ];
  const plans = others.map((identity) =>
    planObservation(
      releasedBinding(),
      observeInputOf(identity),
      observationView(state, identity)
    )
  );
  assert.deepEqual(plans, ["conflict", "conflict"]);
});

test("two native resumes of the session conflict, carry no resumedBy, and refuse the confirm", async () => {
  const read = readingOf(
    resumeOf(HOST_PID, HOST_START),
    resumeOf(HOST_PID + 1, HOST_START + 5)
  );
  const slot: SlotState = await probeReading(read)(releasedBinding());
  assert.equal(slot.state, "conflict");
  assert.equal(slot.resumedBy, undefined);
  const step = await confirmAdoptStep(releasedFile(), confirmInputOf(read));
  assert.deepEqual(step.value, { decision: "refused", reason: "conflict" });
});

test("an unreadable command-line listing carries no resumedBy and stays unknown", async () => {
  const read: CodexProcessesRead = {
    status: "unavailable",
    reason: "command_line_unreadable"
  };
  const slot = await probeReading(read)(releasedBinding());
  assert.equal(slot.state, "unknown");
  assert.equal(slot.resumedBy, undefined);
});

test("after the adoption, a live owner with an armed delegated wait reads as listening, with no recent call", () => {
  const adopted = bindingOf({
    origin: "adopted",
    owner: { clientPid: HOST_PID, clientStartedAt: HOST_START }
  });
  const slot = deriveCodexSlotState(
    adopted,
    { ...sourcesOf(), listening: true, delegatedVerified: true },
    NOW
  );
  assert.deepEqual(
    {
      state: slot.state,
      reason: slot.details.reason,
      listening: slot.details.listening
    },
    { state: "online", reason: "listening_delegated", listening: true }
  );
});
