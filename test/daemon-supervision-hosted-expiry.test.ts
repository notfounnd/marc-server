import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReservationDecision } from "../src/core/activation-reservation-types.js";
import type {
  SlotFacts,
  SupervisionRecord,
  SupervisionStatus
} from "../src/core/activation-supervision-types.js";
import type { QueueFacts } from "../src/daemon/activation-queue-facts.js";
import type { TurnTimeoutRead } from "../src/daemon/activation-turn-timeout-ledger.js";
import type { HostedCard } from "../src/daemon/supervision-hosted-cards.js";
import {
  hostedStartOf,
  type HostedDeps,
  type HostedStart
} from "../src/daemon/supervision-hosted-start.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

const ARCHITECT = "codex-architect";
const MESSAGE_ID = "message-1";
const MESSAGE_AT = "2026-11-17T10:00:00.000Z";
const NOW = "2026-11-17T12:00:00.000Z";
const LATER = "2026-11-17T13:00:00.000Z";
const PAST_LATER = "2026-11-17T13:30:00.000Z";

const CARD: HostedCard = {
  messageId: MESSAGE_ID,
  recipient: ARCHITECT,
  stage: "planning",
  ttlMinutes: 60
};

const HOSTED = {
  state: "online",
  sameHost: true,
  identityVerified: true,
  hostedListening: true
} as SlotFacts;

const GRANTED = {
  status: "granted",
  stage: "planning",
  write: true,
  records: [],
  debit: 1
} as ReservationDecision;

const DEPS: HostedDeps = {
  judge: () => GRANTED,
  apply: (file) => file
};

const READY_FACTS = {
  policy: {
    status: "ready",
    policy: { revision: "r1", pendingTtlMinutes: 60, attemptCap: 2 }
  },
  enabled: true,
  paused: false,
  cycles: { status: "authorized", cyclesPerStage: 3 },
  cyclesPerStage: 3,
  floor: {},
  messages: [{ id: MESSAGE_ID, timestamp: MESSAGE_AT }],
  architects: new Set([ARCHITECT])
} as unknown as QueueFacts;

const TURN = {
  status: "authorized",
  turnTimeoutMinutes: 30
} as TurnTimeoutRead;

function recordWith(status: SupervisionStatus): SupervisionRecord {
  return {
    messageId: MESSAGE_ID,
    messageAt: MESSAGE_AT,
    recipient: ARCHITECT,
    stage: "planning",
    status,
    createdAt: NOW,
    expiresAt: LATER,
    attempt: 0
  };
}

function fileWith(record: SupervisionRecord): ThreadFile {
  return {
    slots: {},
    supervision: { records: [record], floors: {} }
  } as unknown as ThreadFile;
}

function startOf(file: ThreadFile, patch: Partial<HostedStart>): HostedStart {
  return {
    card: CARD,
    file,
    facts: READY_FACTS,
    slot: HOSTED,
    turn: TURN,
    generation: 2,
    graced: false,
    runId: "run-1",
    now: NOW,
    ...patch
  };
}

test("a hosted start of a pending card past its deadline is refused, and the card stays expired", () => {
  const due = startOf(fileWith(recordWith("waiting")), { now: PAST_LATER });
  let judged = 0;
  const step = hostedStartOf(due, {
    judge: () => {
      judged += 1;
      return GRANTED;
    },
    apply: DEPS.apply
  });
  assert.equal(judged, 0);
  assert.deepEqual(step.value.response, {
    decision: "refused",
    reason: "expired"
  });
  assert.equal(
    (step.file as ThreadFile).supervision?.records[0]?.status,
    "expired"
  );
});

test("a hosted start of a pending card not yet at its deadline still starts", () => {
  const live = hostedStartOf(
    startOf(fileWith(recordWith("waiting")), {}),
    DEPS
  );
  assert.equal(live.value.response.decision, "started");
});
