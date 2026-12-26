import assert from "node:assert/strict";
import test from "node:test";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionFacts
} from "../src/core/activation-supervision-types.js";
import type { SlotDetails, SlotStateName } from "../src/core/session-slots.js";
import { occupantProvenOf } from "../src/daemon/supervision-facts.js";

const MESSAGE_AT = "2026-11-10T12:00:00.000Z";

const IDLE: SlotDetails = {
  busy: false,
  listening: false,
  reason: "idle_no_call",
  pastConflict: false
};

function detailsOf(reason: string, busy = false): SlotDetails {
  return { ...IDLE, reason, busy };
}

function slot(
  state: SlotStateName,
  overrides: Partial<SlotFacts> = {}
): SlotFacts {
  return {
    state,
    details: IDLE,
    sameHost: true,
    identityVerified: false,
    ...overrides
  };
}

function facts(slotFacts: SlotFacts): SupervisionFacts {
  return {
    reservation: { status: "granted" },
    slot: slotFacts,
    existing: undefined,
    messageAt: MESSAGE_AT,
    floor: undefined
  };
}

/**
 * The consumer of the proven-occupant fact: the supervision pass writes the card from the judgment. A proven
 * occupant never reaches the Approve (awaiting_confirmation) and never the identity barrier.
 */
const JUDGMENTS: {
  name: string;
  slot: SlotFacts;
  expected: ReturnType<typeof judgeSupervision>;
}[] = [
  {
    name: "a proven occupant found by its native resume, not busy, waits as not_listening",
    slot: slot("online", {
      details: detailsOf("resume_process_found"),
      occupantProven: true
    }),
    expected: { action: "create", status: "waiting", reason: "not_listening" }
  },
  {
    name: "a proven occupant with a running turn waits as busy",
    slot: slot("online", {
      details: detailsOf("turn_running", true),
      occupantProven: true
    }),
    expected: { action: "create", status: "waiting", reason: "busy" }
  },
  {
    name: "a proven occupant with a fresh identified call waits as not_listening",
    slot: slot("online", {
      details: detailsOf("identified_call_fresh"),
      occupantProven: true
    }),
    expected: { action: "create", status: "waiting", reason: "not_listening" }
  },
  {
    name: "an unverified online slot with no proven occupant still waits as identity_unverified",
    slot: slot("online", { details: detailsOf("idle_no_call") }),
    expected: {
      action: "create",
      status: "waiting",
      reason: "identity_unverified"
    }
  },
  {
    name: "a proven occupant on another host still waits as other_host",
    slot: slot("online", {
      sameHost: false,
      details: detailsOf("resume_process_found"),
      occupantProven: true
    }),
    expected: { action: "create", status: "waiting", reason: "other_host" }
  },
  {
    name: "a verified owner that is not busy keeps waiting as not_listening",
    slot: slot("online", {
      identityVerified: true,
      details: detailsOf("owner_listed")
    }),
    expected: { action: "create", status: "waiting", reason: "not_listening" }
  },
  {
    name: "an unbound slot still awaits the human's confirmation",
    slot: slot("unbound"),
    expected: {
      action: "create",
      status: "awaiting_confirmation",
      reason: undefined
    }
  }
];

for (const row of JUDGMENTS) {
  test(`a supervision pass judges ${row.name}`, () => {
    assert.deepStrictEqual(judgeSupervision(facts(row.slot)), row.expected);
  });
}

function stateOf(state: SlotStateName, reason: string) {
  return { state, details: { reason } };
}

/**
 * The producer of the fact: slotFactsOf sets occupantProven from the derived state, so these reasons are the ones
 * a live occupant shows. An unknown slot or an idle online one proves nothing.
 */
const PROOFS: {
  name: string;
  state: ReturnType<typeof stateOf>;
  proven: boolean;
}[] = [
  {
    name: "a native resume found online proves an occupant",
    state: stateOf("online", "resume_process_found"),
    proven: true
  },
  {
    name: "a running turn proves an occupant",
    state: stateOf("online", "turn_running"),
    proven: true
  },
  {
    name: "an idle hosted session proves an occupant",
    state: stateOf("online", "hosted_idle"),
    proven: true
  },
  {
    name: "an owner listed online proves an occupant",
    state: stateOf("online", "owner_listed"),
    proven: true
  },
  {
    name: "an online slot with no recent call proves nothing",
    state: stateOf("online", "idle_no_call"),
    proven: false
  },
  {
    name: "an unknown slot never proves an occupant, whatever its reason",
    state: stateOf("unknown", "turn_running"),
    proven: false
  },
  {
    name: "a Claude session_resumed reason is not in the proven list yet",
    state: stateOf("online", "session_resumed"),
    proven: false
  }
];

for (const row of PROOFS) {
  test(`the occupant fact: ${row.name}`, () => {
    assert.equal(occupantProvenOf(row.state), row.proven);
  });
}
