import assert from "node:assert/strict";
import test from "node:test";
import type { HandoffMarker } from "../src/core/activation-handoff.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  BindingOwner,
  CodexLeaseSource,
  HostedSource,
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const NATIVE = "native-a";
const AUXILIARY = "native-aux";
const HOST_PID = 300;
const HOST_START = 5_000;
const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: HOST_PID, ppid: 1, startedAt: HOST_START }]
};
/** A terminal session: the owner is the TUI process, and the binding has no hosted generation. */
const TUI_OWNER: BindingOwner = {
  clientPid: HOST_PID,
  clientStartedAt: HOST_START
};
const HOSTED_OWNER: BindingOwner = { ...TUI_OWNER, hostGeneration: 3 };
const HOSTED: HostedSource = {
  generation: 3,
  identity: { pid: HOST_PID, startedAt: HOST_START },
  listening: false
};

function bindingOf(owner: BindingOwner): SessionBinding {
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
    conflicts: []
  };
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

/** A grant made `secondsAgo` before now, by the TUI process that owns the session. */
function handoffAt(secondsAgo: number): HandoffMarker {
  return {
    runId: "run-1",
    messageId: "msg-1",
    nativeSessionId: NATIVE,
    generation: 1,
    host: { pid: HOST_PID, startedAt: HOST_START },
    at: new Date(NOW - secondsAgo * 1_000).toISOString()
  };
}

function leaseOf(nativeSessionId: string, expiresAt: number): CodexLeaseSource {
  return {
    nativeSessionId,
    hostPid: HOST_PID,
    hostId: "host-a",
    expiresAt,
    hostStartedAt: HOST_START
  };
}

/** A delegated grant of a terminal session shows it notified and busy, until its window ends or the principal calls. */
test("a terminal session whose delegated grant still holds is notified and busy", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({ handoffs: [handoffAt(10)] }),
    NOW
  );
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "notified");
  assert.equal(slot.details.busy, true);
});

test("once the window of the grant has passed, the session is no longer notified", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({ handoffs: [handoffAt(130)] }),
    NOW
  );
  assert.notEqual(slot.details.reason, "notified");
  assert.equal(slot.state, "unknown");
  assert.equal(slot.details.reason, "idle_no_call");
});

test("an identified call of the principal after the grant ends the handoff: the call takes over as identified_call_fresh", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({
      handoffs: [handoffAt(10)],
      codexLeases: [leaseOf(NATIVE, NOW + 40_000)]
    }),
    NOW
  );
  assert.equal(slot.details.reason, "identified_call_fresh");
});

test("a lease of another session, the auxiliary listener, after the grant does not end the handoff", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({
      handoffs: [handoffAt(10)],
      codexLeases: [leaseOf(AUXILIARY, NOW + 40_000)]
    }),
    NOW
  );
  assert.equal(slot.details.reason, "notified");
  assert.equal(slot.details.busy, true);
});

test("an expired lease of the principal, from before the grant, leaves the window to decide", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({
      handoffs: [handoffAt(10)],
      codexLeases: [leaseOf(NATIVE, NOW - 60_000)]
    }),
    NOW
  );
  assert.equal(slot.details.reason, "notified");
});

test("once the window has passed, an expired lease of the principal reads as lease_expired_host_alive", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({
      handoffs: [handoffAt(130)],
      codexLeases: [leaseOf(NATIVE, NOW - 60_000)]
    }),
    NOW
  );
  assert.equal(slot.details.reason, "lease_expired_host_alive");
});

test("a terminal session whose owner process has ended is never notified: the owner rule decides first", () => {
  const slot = deriveCodexSlotState(
    bindingOf(TUI_OWNER),
    sourcesOf({
      hostTable: { status: "available", rows: [] },
      handoffs: [handoffAt(10)]
    }),
    NOW
  );
  assert.notEqual(slot.details.reason, "notified");
  assert.notEqual(slot.details.busy, true);
});

/** The R2 regression: a hosted session keeps its hosted reason; the handoff never changes it, nor its remote copy. */
test("a hosted session with a grant that still holds keeps hosted_idle, not notified", () => {
  const slot = deriveCodexSlotState(
    bindingOf(HOSTED_OWNER),
    sourcesOf({ hosted: HOSTED, handoffs: [handoffAt(10)] }),
    NOW
  );
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "hosted_idle");
  assert.equal(slot.details.busy, false);
});
