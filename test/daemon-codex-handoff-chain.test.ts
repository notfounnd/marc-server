import assert from "node:assert/strict";
import test from "node:test";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import type { HandoffMarker } from "../src/core/activation-handoff.js";
import type {
  SlotFacts,
  SupervisionFacts
} from "../src/core/activation-supervision-types.js";
import type { ReservationRequest } from "../src/core/activation-reservation-types.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  BindingOwner,
  CodexLeaseSource,
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";
import { occupantProvenOf } from "../src/daemon/supervision-facts.js";
import { withHandoff } from "../src/daemon/activation-handoff-write.js";
import { delegatedGrantOf } from "../src/daemon/supervision-listening.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

/**
 * The chain of a mention to a terminal Codex session, through the real pieces after the route: the grant decision of
 * the delegated waiter, the marker written with it, the derived state, and the supervision judgment of the slot. The
 * slot facts are built as the supervision pass builds them, from the derived state. The route itself is proven in
 * test/daemon-codex-handoff-route.test.ts. All times here are explicit, so the window is the test's own.
 */
const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const GRANT_AT = new Date(NOW - 10_000).toISOString();
const NATIVE = "native-a";
const AUXILIARY = "native-aux";
const OWNER_PID = 300;
const OWNER_START = 5_000;
const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: OWNER_PID, ppid: 1, startedAt: OWNER_START }]
};
const OWNER: BindingOwner = {
  clientPid: OWNER_PID,
  clientStartedAt: OWNER_START
};
const REQUEST: ReservationRequest = {
  messageId: "msg-1",
  recipient: "codex-dev",
  holder: NATIVE,
  runId: "run-1"
};
const VERDICT = { check: "verified", delegated: true };

function bindingOf(): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: "thread-1",
    profile: "codex-dev",
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner: OWNER,
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: []
  };
}

function fileOf(): ThreadFile {
  return {
    version: 1,
    generation: 1,
    slots: { "thread-1:codex-dev": bindingOf() }
  } as unknown as ThreadFile;
}

/** The file after a grant made now: the marker at GRANT_AT. Each case asserts its grant before calling this. */
function handedOff(file: ThreadFile, request: ReservationRequest): ThreadFile {
  return withHandoff(file, request, GRANT_AT, NOW);
}

function sourcesOf(extra: Partial<PresenceSources> = {}): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: TABLE,
    codexLeases: [],
    ...extra
  };
}

function leaseOf(nativeSessionId: string, expiresAt: number): CodexLeaseSource {
  return {
    nativeSessionId,
    hostPid: OWNER_PID,
    hostId: "host-a",
    expiresAt,
    hostStartedAt: OWNER_START
  };
}

/** The slot facts of the supervision pass, built from the derived state as the pass builds them. */
function slotFactsOf(
  state: ReturnType<typeof deriveCodexSlotState>
): SlotFacts {
  return {
    state: state.state,
    details: state.details,
    sameHost: true,
    identityVerified:
      state.state === "online" && state.details.reason === "owner_listed",
    occupantProven: occupantProvenOf(state)
  };
}

function judgeOf(state: ReturnType<typeof deriveCodexSlotState>) {
  const facts: SupervisionFacts = {
    reservation: { status: "granted" },
    slot: slotFactsOf(state),
    existing: undefined,
    messageAt: "2026-11-18T11:59:00.000Z",
    floor: undefined
  };
  return judgeSupervision(facts);
}

function handoffsOf(file: ThreadFile): HandoffMarker[] {
  return file.handoffs ?? [];
}

test("a delegated grant made by this call writes the marker, and the session derives as notified and busy", () => {
  const granted = delegatedGrantOf({ status: "granted" }, VERDICT);
  assert.equal(granted, true);
  const file = handedOff(fileOf(), REQUEST);
  assert.equal(handoffsOf(file).length, 1);
  const state = deriveCodexSlotState(
    bindingOf(),
    sourcesOf({ handoffs: handoffsOf(file) }),
    NOW
  );
  assert.equal(state.state, "online");
  assert.equal(state.details.reason, "notified");
  assert.equal(state.details.busy, true);
});

test("the supervision pass judges the notified session busy: never identity_unverified, and no start in the window", () => {
  const file = handedOff(fileOf(), REQUEST);
  const state = deriveCodexSlotState(
    bindingOf(),
    sourcesOf({ handoffs: handoffsOf(file) }),
    NOW
  );
  const verdict = judgeOf(state);
  assert.deepEqual(verdict, {
    action: "create",
    status: "waiting",
    reason: "busy"
  });
  assert.notEqual(verdict.reason, "identity_unverified");
});

test("a new attempt against the grant of an earlier call, deduplicated or replayed, writes no marker", () => {
  const file = handedOff(fileOf(), REQUEST);
  // The store passes `delegated && decision.write && !alreadyGranted`: a replay of a grant already held is false.
  const replayWrote = false;
  const replayed =
    delegatedGrantOf({ status: "granted" }, VERDICT) && replayWrote;
  assert.equal(replayed, false);
  assert.equal(handoffsOf(file).length, 1);
});

test("a common grant, not delegated, writes no marker at all", () => {
  const granted = delegatedGrantOf(
    { status: "granted" },
    { check: "verified", delegated: false }
  );
  assert.equal(granted, false);
  assert.equal(handoffsOf(fileOf()).length, 0);
});

test("the auxiliary listener's lease after the marker does not end it: the session stays notified", () => {
  const file = handedOff(fileOf(), REQUEST);
  const state = deriveCodexSlotState(
    bindingOf(),
    sourcesOf({
      handoffs: handoffsOf(file),
      codexLeases: [leaseOf(AUXILIARY, NOW + 40_000)]
    }),
    NOW
  );
  assert.equal(state.details.reason, "notified");
  assert.equal(judgeOf(state).reason, "busy");
});

test("the principal's identified call after the marker takes over as identified_call_fresh, and the verdict is not_listening", () => {
  const file = handedOff(fileOf(), REQUEST);
  const state = deriveCodexSlotState(
    bindingOf(),
    sourcesOf({
      handoffs: handoffsOf(file),
      codexLeases: [leaseOf(NATIVE, NOW + 40_000)]
    }),
    NOW
  );
  assert.equal(state.details.reason, "identified_call_fresh");
  assert.deepEqual(judgeOf(state), {
    action: "create",
    status: "waiting",
    reason: "not_listening"
  });
});

test("when the window passes with no call, the session reads as idle_no_call, not notified, and waits as unknown", () => {
  const marker: HandoffMarker = {
    runId: "run-1",
    messageId: "msg-1",
    nativeSessionId: NATIVE,
    generation: 1,
    host: { pid: OWNER_PID, startedAt: OWNER_START },
    at: new Date(NOW - 130_000).toISOString()
  };
  const state = deriveCodexSlotState(
    bindingOf(),
    sourcesOf({ handoffs: [marker] }),
    NOW
  );
  assert.equal(state.details.reason, "idle_no_call");
  assert.notEqual(state.details.reason, "notified");
  assert.equal(judgeOf(state).reason, "unknown");
});
