import assert from "node:assert/strict";
import test from "node:test";
import type { SlotState, SlotStateName } from "../src/core/session-slots.js";
import {
  slotKey,
  type SessionBinding,
  type SlotKey
} from "../src/core/session-slots.js";
import {
  acquireStep,
  type AcquireDependencies
} from "../src/daemon/session-operations.js";
import type {
  AcquireInput,
  SessionProbe
} from "../src/daemon/session-registry.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

const SLOT: SlotKey = {
  workspaceId: "ws-acquire",
  threadId: "thread-acquire",
  profile: "codex-software-architect"
};
const REAL_ID = "f5-thread-real";
const NOW = "2026-11-14T12:00:00.000Z";

const DEPS: AcquireDependencies = {
  newSessionId: () => "claude-uuid-minted",
  newOwnerToken: () => "owner-new",
  now: () => NOW
};

function probeReturning(state: SlotStateName): SessionProbe {
  return async () => slotOf(state);
}

function slotOf(state: SlotStateName): SlotState {
  return {
    state,
    details: {
      busy: false,
      listening: false,
      reason: `test_${state}`,
      pastConflict: false
    }
  };
}

function bindingOf(overrides: Partial<SessionBinding>): SessionBinding {
  return {
    workspaceId: SLOT.workspaceId,
    threadId: SLOT.threadId,
    profile: SLOT.profile,
    client: "codex",
    nativeSessionId: REAL_ID,
    hostId: "host-1",
    origin: "supervisor",
    generation: 3,
    owner: { ownerToken: "owner-old" },
    boundAt: "2026-11-14T11:00:00.000Z",
    conflicts: [],
    endedAt: "2026-11-14T11:30:00.000Z",
    ...overrides
  };
}

/** A thread file holding the given slots at the given generation. */
function fileOf(
  slots: Record<string, SessionBinding>,
  generation: number
): ThreadFile {
  return { version: 1, generation, slots } as unknown as ThreadFile;
}

/** A thread file whose only slot is the given binding, at the binding's generation. */
function fileWith(binding: SessionBinding): ThreadFile {
  return fileOf({ [slotKey(SLOT)]: binding }, binding.generation);
}

function codexInput(runId: string, generation: number): AcquireInput {
  return {
    slot: SLOT,
    expectedGeneration: generation,
    hostId: "host-1",
    client: "codex",
    runId
  };
}

test("a new Codex profile gets the pending marker of its run, never an invented id", async () => {
  const step = await acquireStep(
    fileOf({}, 0),
    codexInput("run-new", 0),
    probeReturning("unbound"),
    DEPS
  );
  assert.equal(step.value.decision, "acquired");
  assert.equal(step.value.decision === "acquired" && step.value.mode, "new");
  assert.equal(
    step.value.decision === "acquired" && step.value.nativeSessionId,
    "pending:run-new"
  );
  const binding = step.file?.slots[slotKey(SLOT)];
  assert.equal(binding?.client, "codex");
  assert.equal(binding?.nativeSessionPending, true);
});

test("a binding still pending is started again as a new thread under the new run, not resumed", async () => {
  const pending = bindingOf({
    nativeSessionId: "pending:run-old",
    nativeSessionPending: true
  });
  const step = await acquireStep(
    fileWith(pending),
    codexInput("run-second", 3),
    probeReturning("ended"),
    DEPS
  );
  assert.equal(step.value.decision === "acquired" && step.value.mode, "new");
  assert.equal(
    step.value.decision === "acquired" && step.value.nativeSessionId,
    "pending:run-second"
  );
});

test("an ended Codex binding with a recorded thread resumes that thread, with no pending flag", async () => {
  const step = await acquireStep(
    fileWith(bindingOf({})),
    codexInput("run-resume", 3),
    probeReturning("ended"),
    DEPS
  );
  assert.equal(step.value.decision === "acquired" && step.value.mode, "resume");
  assert.equal(
    step.value.decision === "acquired" && step.value.nativeSessionId,
    REAL_ID
  );
  assert.equal(
    step.file?.slots[slotKey(SLOT)]?.nativeSessionPending,
    undefined
  );
});

test("a Codex binding with a live or unproven slot refuses the acquire, so no second turn or fork starts", async () => {
  const rows: { state: SlotStateName; live: boolean }[] = [
    { state: "online", live: true },
    { state: "unknown", live: true }
  ];
  const results = await Promise.all(
    rows.map((row) =>
      acquireStep(
        fileWith(bindingOf({})),
        codexInput("run-refused", 3),
        probeReturning(row.state),
        DEPS
      )
    )
  );
  assert.deepEqual(
    results.map((result) => result.value.decision),
    ["refused", "refused"]
  );
});

test("a Claude binding keeps the daemon's session id and resumes it, as before the Codex rules", async () => {
  const claude: AcquireInput = {
    slot: SLOT,
    expectedGeneration: 0,
    hostId: "host-1"
  };
  const step = await acquireStep(
    fileOf({}, 0),
    claude,
    probeReturning("unbound"),
    DEPS
  );
  assert.equal(
    step.value.decision === "acquired" && step.value.nativeSessionId,
    "claude-uuid-minted"
  );
  assert.equal(step.file?.slots[slotKey(SLOT)]?.client, "claude-code");
  assert.equal(
    step.file?.slots[slotKey(SLOT)]?.nativeSessionPending,
    undefined
  );
});
