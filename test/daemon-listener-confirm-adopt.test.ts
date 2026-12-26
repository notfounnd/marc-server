import assert from "node:assert/strict";
import test from "node:test";
import type {
  SessionBinding,
  SlotState,
  SlotStateName
} from "../src/core/session-slots.js";
import { slotKey } from "../src/core/session-slots.js";
import {
  confirmAdoptStep,
  type ConfirmAdoptInput
} from "../src/daemon/listener-confirm.js";
import { ENROLLMENT_TTL_MS } from "../src/daemon/listener-file.js";
import type { ResolvedIdentity } from "../src/daemon/presence.js";
import type { SessionProbe } from "../src/daemon/session-registry.js";
import { confirmStep } from "../src/daemon/listener-steps.js";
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
  bindingOf,
  enrolled,
  fileWith
} from "./daemon-listener-step-fixtures.js";

const ENROLLMENT = "enrollment-a";
const KEY = slotKey({ workspaceId: "ws", threadId: THREAD, profile: CODEX });
const RELEASED_AT = "2026-11-14T11:30:00.000Z";
const LATER = "2026-11-14T13:00:00.000Z";

/** The principal's identity as the daemon resolves it: the same host process and start as the enrollment. */
function principalOf(
  overrides: Partial<ResolvedIdentity> = {}
): ResolvedIdentity {
  return {
    client: "codex",
    nativeSessionId: PRINCIPAL,
    clientPid: HOST_PID,
    clientStartedAt: HOST_START,
    hostId: HOST_ID,
    ...overrides
  };
}

function stateOf(state: SlotStateName): SlotState {
  return {
    state,
    details: {
      busy: false,
      listening: false,
      reason: "stub",
      pastConflict: false
    }
  };
}

/** A probe that answers the same derived state for any binding of the slot. */
function probeOf(state: SlotStateName): SessionProbe {
  return async () => stateOf(state);
}

/** A probe that must never run: an unbound slot has nothing to derive. */
const NO_PROBE: SessionProbe = async () => {
  throw new Error("an unbound slot must not be probed");
};

/** A thread file with one helper enrolled, and the slot bound to the given binding. */
function enrolledFile(binding: SessionBinding, generation: number): ThreadFile {
  const withEnrollment = enrolled(fileWith(binding), HELPER_A, ENROLLMENT);
  return { ...withEnrollment, generation };
}

/** A thread file with one helper enrolled, and no binding for the slot yet. */
function enrolledUnboundFile(generation: number): ThreadFile {
  const base = { ...fileWith(bindingOf()), slots: {} };
  return { ...enrolled(base, HELPER_A, ENROLLMENT), generation };
}

function inputOf(
  overrides: Partial<ConfirmAdoptInput> = {}
): ConfirmAdoptInput {
  return {
    workspaceId: "ws",
    threadId: THREAD,
    enrollmentId: ENROLLMENT,
    principal: principalOf(),
    hostId: HOST_ID,
    roleOf: () => "architect",
    probe: probeOf("ended"),
    nowMs: NOW,
    ...overrides
  };
}

/** Everything of a thread file except its slots, its listeners and its generation: the rest must not move. */
function restOf(file: ThreadFile): Record<string, unknown> {
  const {
    slots: _slots,
    listeners: _listeners,
    generation: _generation,
    ...rest
  } = file;
  return rest;
}

test("a resumed principal takes its released slot and is confirmed at the final generation", async () => {
  const released = bindingOf({ endedAt: RELEASED_AT });
  const file = enrolledFile(released, 1);
  const step = await confirmAdoptStep(file, inputOf());
  const next = step.file as ThreadFile;
  const binding = next.slots[KEY];

  assert.deepEqual(step.value, { decision: "confirmed" });
  assert.equal(binding?.generation, 2);
  assert.equal(binding?.origin, "adopted");
  assert.equal(binding?.endedAt, undefined);
  assert.deepEqual(binding?.owner, {
    clientPid: HOST_PID,
    clientStartedAt: HOST_START
  });
  assert.equal(next.listeners?.delegations[0]?.generation, 2);
});

test("the first confirm of an unbound slot adopts it with a verified identity, without probing", async () => {
  const file = enrolledUnboundFile(0);
  const step = await confirmAdoptStep(file, inputOf({ probe: NO_PROBE }));
  const next = step.file as ThreadFile;

  assert.deepEqual(step.value, { decision: "confirmed" });
  assert.equal(next.slots[KEY]?.generation, 1);
  assert.equal(next.listeners?.delegations[0]?.generation, 1);
});

test("another conversation on an ended slot is refused with session_mismatch and writes nothing", async () => {
  const other = bindingOf({
    nativeSessionId: "session-other",
    endedAt: RELEASED_AT
  });
  const file = enrolledFile(other, 1);
  const step = await confirmAdoptStep(file, inputOf());

  assert.deepEqual(step.value, {
    decision: "refused",
    reason: "session_mismatch"
  });
  assert.equal(step.file, undefined);
  assert.equal(file.slots[KEY]?.nativeSessionId, "session-other");
});

const HOST_MISMATCH_CASES = [
  {
    name: "a principal on another machine",
    principal: principalOf({ hostId: "host-2" }),
    hostId: HOST_ID
  },
  {
    name: "another instance of the same pid, with another start instant",
    principal: principalOf({ clientStartedAt: HOST_START + 1000 }),
    hostId: HOST_ID
  },
  {
    name: "a daemon on another host than the enrollment",
    principal: principalOf(),
    hostId: "host-2"
  }
];

for (const item of HOST_MISMATCH_CASES) {
  test(`a host mismatch is refused before any write: ${item.name}`, async () => {
    const file = enrolledFile(bindingOf(), 1);
    const step = await confirmAdoptStep(
      file,
      inputOf({ principal: item.principal, hostId: item.hostId })
    );

    assert.deepEqual(step.value, {
      decision: "refused",
      reason: "host_mismatch"
    });
    assert.equal(step.file, undefined);
  });
}

test("an unreadable principal start is refused with host_start_unreadable", async () => {
  const file = enrolledFile(bindingOf(), 1);
  const step = await confirmAdoptStep(
    file,
    inputOf({ principal: principalOf({ clientStartedAt: undefined }) })
  );

  assert.deepEqual(step.value, {
    decision: "refused",
    reason: "host_start_unreadable"
  });
  assert.equal(step.file, undefined);
});

const PLAN_REFUSAL_CASES = [
  {
    name: "an old host still owns the slot while it is online",
    binding: bindingOf({ owner: { clientPid: 4999, clientStartedAt: 500 } }),
    state: "online" as const,
    reason: "conflict"
  },
  {
    name: "an old host of unknown state is not taken",
    binding: bindingOf({ owner: { clientPid: 4999, clientStartedAt: 500 } }),
    state: "unknown" as const,
    reason: "conflict"
  },
  {
    name: "an incomplete reservation never becomes ownership through a confirm",
    binding: bindingOf({
      owner: { ownerToken: "owner-token", reservedAt: RELEASED_AT }
    }),
    state: "reserved" as const,
    reason: "claim_refused"
  },
  {
    name: "an observation older than the binding is stale",
    binding: bindingOf({ observedAt: LATER }),
    state: "online" as const,
    reason: "stale_observation"
  }
];

for (const item of PLAN_REFUSAL_CASES) {
  test(`a refused observation plan writes nothing: ${item.name}`, async () => {
    const file = enrolledFile(item.binding, 1);
    const step = await confirmAdoptStep(
      file,
      inputOf({ probe: probeOf(item.state) })
    );

    assert.deepEqual(step.value, { decision: "refused", reason: item.reason });
    assert.equal(step.file, undefined);
  });
}

test("an expired enrollment is not consumed by a confirm", async () => {
  const file = enrolledFile(bindingOf({ endedAt: RELEASED_AT }), 1);
  const step = await confirmAdoptStep(
    file,
    inputOf({ nowMs: NOW + ENROLLMENT_TTL_MS })
  );

  assert.deepEqual(step.value, {
    decision: "refused",
    reason: "enrollment_not_found"
  });
  assert.equal(step.file, undefined);
});

test("a refusal of the final confirm after the plan writes nothing, even with the adoption prepared", async () => {
  const file = enrolledFile(bindingOf({ endedAt: RELEASED_AT }), 1);
  const seen: Array<number | undefined> = [];
  const refusingConfirm: typeof confirmStep = (candidate) => {
    seen.push(candidate.slots[KEY]?.generation);
    return { value: { decision: "refused", reason: "session_mismatch" } };
  };
  const step = await confirmAdoptStep(file, inputOf(), refusingConfirm);

  assert.deepEqual(seen, [2]);
  assert.deepEqual(step.value, {
    decision: "refused",
    reason: "session_mismatch"
  });
  assert.equal(step.file, undefined);
});

test("the owner already in place is confirmed without moving its owner, generation, token or host generation", async () => {
  const owned = bindingOf({
    owner: {
      clientPid: HOST_PID,
      clientStartedAt: HOST_START,
      ownerToken: "owner-token",
      hostGeneration: 3
    }
  });
  const file = enrolledFile(owned, 1);
  const step = await confirmAdoptStep(
    file,
    inputOf({ probe: probeOf("online") })
  );
  const next = step.file as ThreadFile;

  assert.deepEqual(step.value, { decision: "confirmed" });
  assert.deepEqual(next.slots[KEY], owned);
  assert.equal(next.listeners?.delegations[0]?.generation, 1);
});

test("the delegation takes the final generation, and the rest of the thread file does not move", async () => {
  const file = enrolledFile(bindingOf({ endedAt: RELEASED_AT }), 1);
  const step = await confirmAdoptStep(file, inputOf());
  const next = step.file as ThreadFile;

  assert.equal(
    next.listeners?.delegations[0]?.generation,
    next.slots[KEY]?.generation
  );
  assert.deepEqual(restOf(next), restOf(file));
});
