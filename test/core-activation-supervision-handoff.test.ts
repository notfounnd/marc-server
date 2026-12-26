import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isHostedHandoff,
  judgeSupervision,
  type HandoffFacts
} from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionFacts,
  SupervisionRecord,
  SupervisionStatus,
  SupervisionVerdict
} from "../src/core/activation-supervision-types.js";

const NOW = "2026-11-17T12:00:00.000Z";
const MESSAGE_AT = "2026-11-17T10:00:00.000Z";
const LATER_FLOOR = "2026-11-18T00:00:00.000Z";

const HOSTED = {
  state: "online",
  sameHost: true,
  identityVerified: true,
  hostedListening: true
} as SlotFacts;
const DELEGATED = {
  state: "online",
  sameHost: true,
  identityVerified: true,
  delegatedListening: true
} as SlotFacts;

const NONE_LISTENING: SupervisionVerdict = {
  action: "none",
  reason: "listening"
};
const SUPERSEDED_LISTENING: SupervisionVerdict = {
  action: "update",
  status: "superseded",
  reason: "listening"
};

function recordWith(status: SupervisionStatus): SupervisionRecord {
  return {
    messageId: "message-1",
    messageAt: MESSAGE_AT,
    recipient: "codex-architect",
    stage: "planning",
    status,
    createdAt: NOW,
    expiresAt: NOW,
    attempt: 0
  };
}

function factsOf(patch: Partial<SupervisionFacts>): SupervisionFacts {
  return {
    reservation: { status: "granted" },
    slot: HOSTED,
    existing: recordWith("waiting"),
    messageAt: MESSAGE_AT,
    floor: undefined,
    ...patch
  };
}

type VerdictRow = {
  name: string;
  facts: SupervisionFacts;
  verdict: SupervisionVerdict;
};

const VERDICT_ROWS: readonly VerdictRow[] = [
  {
    name: "a fresh granted mention on a hosted listener makes no card",
    facts: factsOf({ existing: undefined }),
    verdict: NONE_LISTENING
  },
  {
    name: "a pending card of a granted mention is handed over",
    facts: factsOf({}),
    verdict: NONE_LISTENING
  },
  {
    name: "an awaiting card of a granted mention is handed over",
    facts: factsOf({ existing: recordWith("awaiting_confirmation") }),
    verdict: NONE_LISTENING
  },
  {
    name: "a held mention's pending card on a delegated listener is superseded",
    facts: factsOf({
      reservation: { status: "held", reason: "paused" },
      slot: DELEGATED
    }),
    verdict: SUPERSEDED_LISTENING
  },
  {
    name: "a held mention on a hosted listener makes a waiting card with its hold",
    facts: factsOf({
      existing: undefined,
      reservation: { status: "held", reason: "workspace_paused" }
    }),
    verdict: { action: "create", status: "waiting", reason: "workspace_paused" }
  },
  {
    name: "a held mention on a hosted listener keeps its pending card waiting",
    facts: factsOf({
      reservation: { status: "held", reason: "workspace_paused" }
    }),
    verdict: { action: "update", status: "waiting", reason: "workspace_paused" }
  },
  {
    name: "a pending card below the floor is superseded as before",
    facts: factsOf({ floor: LATER_FLOOR }),
    verdict: SUPERSEDED_LISTENING
  },
  {
    name: "a pending card on a delegated listener is superseded",
    facts: factsOf({ slot: DELEGATED }),
    verdict: SUPERSEDED_LISTENING
  },
  {
    name: "a starting card is left alone",
    facts: factsOf({ existing: recordWith("starting") }),
    verdict: { action: "none", reason: "already_starting" }
  },
  {
    name: "a superseded card is left alone",
    facts: factsOf({ existing: recordWith("superseded") }),
    verdict: { action: "none", reason: "already_superseded" }
  }
];

for (const row of VERDICT_ROWS) {
  test("judgeSupervision hosted handoff: " + row.name, () => {
    assert.deepEqual(judgeSupervision(row.facts), row.verdict);
  });
}

const HANDOFF: HandoffFacts = {
  slot: HOSTED,
  existing: recordWith("waiting"),
  granted: true,
  messageAt: MESSAGE_AT,
  floor: undefined
};

type HandoffRow = {
  name: string;
  patch: Partial<HandoffFacts>;
  expected: boolean;
};

const HANDOFF_ROWS: readonly HandoffRow[] = [
  { name: "a pending card is a handoff", patch: {}, expected: true },
  {
    name: "a fresh mention is a handoff",
    patch: { existing: undefined },
    expected: true
  },
  {
    name: "a starting card is never a handoff",
    patch: { existing: recordWith("starting") },
    expected: false
  },
  {
    name: "a running card is never a handoff",
    patch: { existing: recordWith("running") },
    expected: false
  },
  {
    name: "a mention on another host is not a handoff",
    patch: { slot: { ...HOSTED, sameHost: false } as SlotFacts },
    expected: false
  },
  {
    name: "a held mention is not a handoff",
    patch: { granted: false },
    expected: false
  },
  {
    name: "a mention below the floor is not a handoff",
    patch: { floor: LATER_FLOOR },
    expected: false
  },
  {
    name: "a mention without judged slot is not a handoff",
    patch: { slot: undefined },
    expected: false
  }
];

for (const row of HANDOFF_ROWS) {
  test("isHostedHandoff: " + row.name, () => {
    assert.equal(isHostedHandoff({ ...HANDOFF, ...row.patch }), row.expected);
  });
}
