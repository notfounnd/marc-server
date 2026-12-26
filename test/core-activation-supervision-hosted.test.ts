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

/** The judgment of a hosted session listening on the daemon's own channel. Its details stay idle, as in the delegated case. */
const HOSTED: Partial<SlotFacts> = { hostedListening: true };

function slot(
  state: SlotStateName,
  overrides: Partial<SlotFacts> = {}
): SlotFacts {
  return {
    state,
    details: IDLE,
    sameHost: true,
    identityVerified: true,
    ...overrides
  };
}

function facts(overrides: Partial<SupervisionFacts> = {}): SupervisionFacts {
  return {
    reservation: { status: "granted" },
    slot: slot("online", HOSTED),
    existing: undefined,
    messageAt: MESSAGE_AT,
    floor: undefined,
    ...overrides
  };
}

function record(overrides: Partial<SupervisionRecord> = {}): SupervisionRecord {
  return {
    messageId: "msg-hosted",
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
    name: "a hosted session listening on an online slot creates no card",
    facts: facts(),
    verdict: { action: "none", reason: "listening" }
  },
  {
    name: "a hosted session listening on an unknown slot with its host here creates no card",
    facts: facts({ slot: slot("unknown", HOSTED) }),
    verdict: { action: "none", reason: "listening" }
  },
  {
    name: "a waiting card of a granted mention on a hosted listening slot is handed over",
    facts: facts({ existing: record({ status: "waiting" }) }),
    verdict: { action: "none", reason: "listening" }
  },
  {
    name: "a hosted session on another host is barred as an unknown occupant",
    facts: facts({ slot: slot("unknown", { ...HOSTED, sameHost: false }) }),
    verdict: { action: "create", status: "waiting", reason: "unknown" }
  },
  {
    name: "without the hosted flag an online slot with a verified identity waits as not listening",
    facts: facts({ slot: slot("online") }),
    verdict: { action: "create", status: "waiting", reason: "not_listening" }
  },
  {
    name: "without the hosted flag an unknown slot is barred and waits",
    facts: facts({ slot: slot("unknown") }),
    verdict: { action: "create", status: "waiting", reason: "unknown" }
  }
];

for (const row of ROWS) {
  test(`hosted listening card rule: ${row.name}`, () => {
    assert.deepEqual(judgeSupervision(row.facts), row.verdict);
  });
}
