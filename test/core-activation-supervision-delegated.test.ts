import assert from "node:assert/strict";
import test from "node:test";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionFacts,
  SupervisionRecord,
  SupervisionVerdict
} from "../src/core/activation-supervision-types.js";
import type { SlotDetails, SlotStateName } from "../src/core/session-slots.js";

const EARLIER = "2026-11-10T11:00:00.000Z";
const MESSAGE_AT = "2026-11-10T12:00:00.000Z";
const LATER = "2026-11-10T13:00:00.000Z";
const RECIPIENT = "codex-software-architect";

const IDLE: SlotDetails = {
  busy: false,
  listening: false,
  reason: "lease_expired_host_alive",
  pastConflict: false
};

/** The strict evidence of a verified delegated wait: the slot's flag, with its details left idle. */
const DELEGATED: Partial<SlotFacts> = { delegatedListening: true };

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

function facts(overrides: Partial<SupervisionFacts> = {}): SupervisionFacts {
  return {
    reservation: { status: "granted" },
    slot: slot("unknown", DELEGATED),
    existing: undefined,
    messageAt: MESSAGE_AT,
    floor: undefined,
    ...overrides
  };
}

function record(overrides: Partial<SupervisionRecord> = {}): SupervisionRecord {
  return {
    messageId: "msg-1",
    messageAt: MESSAGE_AT,
    recipient: RECIPIENT,
    stage: "planning",
    status: "waiting",
    createdAt: EARLIER,
    expiresAt: LATER,
    attempt: 0,
    ...overrides
  };
}

const ROWS: ReadonlyArray<{
  name: string;
  facts: SupervisionFacts;
  verdict: SupervisionVerdict;
}> = [
  {
    name: "a verified delegated wait counts for an online slot, with no card created",
    facts: facts({ slot: slot("online", DELEGATED) }),
    verdict: { action: "none", reason: "listening" }
  },
  {
    name: "a verified delegated wait counts for an unknown slot with a live host, with no card created",
    facts: facts(),
    verdict: { action: "none", reason: "listening" }
  },
  {
    name: "a waiting card of the mention is superseded by the listening reason",
    facts: facts({ existing: record({ status: "waiting" }) }),
    verdict: { action: "update", status: "superseded", reason: "listening" }
  },
  {
    name: "an awaiting card of the mention is superseded by the listening reason",
    facts: facts({
      existing: record({ status: "awaiting_confirmation" })
    }),
    verdict: { action: "update", status: "superseded", reason: "listening" }
  },
  {
    name: "a starting card is left alone",
    facts: facts({ existing: record({ status: "starting" }) }),
    verdict: { action: "none", reason: "already_starting" }
  },
  {
    name: "a running card is left alone",
    facts: facts({ existing: record({ status: "running" }) }),
    verdict: { action: "none", reason: "already_running" }
  },
  {
    name: "a superseded card is not recreated by a later pass",
    facts: facts({ existing: record({ status: "superseded" }) }),
    verdict: { action: "none", reason: "already_superseded" }
  },
  {
    name: "an unknown slot with only its own lock stays barred",
    facts: facts({
      slot: slot("unknown", { details: { ...IDLE, listening: true } })
    }),
    verdict: { action: "create", status: "waiting", reason: "unknown" }
  },
  {
    name: "an unknown slot without a delegated wait stays barred",
    facts: facts({ slot: slot("unknown") }),
    verdict: { action: "create", status: "waiting", reason: "unknown" }
  },
  {
    name: "a delegated wait on another host does not relax an unknown slot",
    facts: facts({ slot: slot("unknown", { ...DELEGATED, sameHost: false }) }),
    verdict: { action: "create", status: "waiting", reason: "unknown" }
  },
  {
    name: "a delegated wait on another host does not count for an online slot",
    facts: facts({ slot: slot("online", { ...DELEGATED, sameHost: false }) }),
    verdict: { action: "create", status: "waiting", reason: "other_host" }
  },
  {
    name: "a delegated wait does not relax a reserved slot",
    facts: facts({ slot: slot("reserved", DELEGATED) }),
    verdict: { action: "create", status: "waiting", reason: "busy" }
  }
];

for (const row of ROWS) {
  test(`delegated listening judgment: ${row.name}`, () => {
    assert.deepEqual(judgeSupervision(row.facts), row.verdict);
  });
}
