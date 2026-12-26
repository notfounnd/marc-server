import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReservationDecision } from "../src/core/activation-reservation-types.js";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionFacts,
  SupervisionRecord,
  SupervisionStatus,
  SupervisionVerdict
} from "../src/core/activation-supervision-types.js";
import type { ChatMessage } from "../src/core/types.js";
import type { QueueFacts } from "../src/daemon/activation-queue-facts.js";
import type { TurnTimeoutRead } from "../src/daemon/activation-turn-timeout-ledger.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  hostedCardsOf,
  type HostedCard,
  type HostedJudgment
} from "../src/daemon/supervision-hosted-cards.js";
import {
  hostedStartOf,
  type HostedDeps,
  type HostedStart
} from "../src/daemon/supervision-hosted-start.js";

const ARCHITECT = "codex-architect";
const MESSAGE_ID = "message-1";
const MESSAGE_AT = "2026-11-17T10:00:00.000Z";
const NOW = "2026-11-17T12:00:00.000Z";
const LATER = "2026-11-17T13:00:00.000Z";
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
const NONE_LISTENING: SupervisionVerdict = {
  action: "none",
  reason: "listening"
};

const GRANTED = {
  status: "granted",
  stage: "planning",
  write: true,
  records: [],
  debit: 1
} as ReservationDecision;
const HELD_DECISION = {
  status: "held",
  stage: "planning",
  write: false,
  records: [],
  debit: 0,
  reason: "workspace_paused"
} as ReservationDecision;
const BUDGET_DECISION = {
  ...HELD_DECISION,
  reason: "budget_exhausted"
} as ReservationDecision;
const DEPS: HostedDeps = {
  judge: () => GRANTED,
  apply: (file) => file
};

type ReadyPolicy = Extract<QueueFacts["policy"], { status: "ready" }>;
const READY_POLICY = {
  revision: "r1",
  pendingTtlMinutes: 60,
  attemptCap: 2
} as ReadyPolicy["policy"];
const READY_FACTS: QueueFacts = {
  policy: { status: "ready", policy: READY_POLICY },
  enabled: true,
  paused: false,
  cycles: { status: "authorized", cyclesPerStage: 3 },
  cyclesPerStage: 3,
  floor: {} as QueueFacts["floor"],
  messages: [{ id: MESSAGE_ID, timestamp: MESSAGE_AT } as ChatMessage],
  architects: new Set([ARCHITECT])
};
const TURN = {
  status: "authorized",
  turnTimeoutMinutes: 30
} as TurnTimeoutRead;
const EMPTY = {
  slots: {},
  supervision: { records: [], floors: {} }
} as unknown as ThreadFile;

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

function factsOf(
  existing: SupervisionRecord | undefined,
  slot: SlotFacts,
  reservation: SupervisionFacts["reservation"] = { status: "granted" }
): SupervisionFacts {
  return {
    reservation,
    slot,
    existing,
    messageAt: MESSAGE_AT,
    floor: undefined
  };
}

function judgmentOf(
  existing: SupervisionRecord | undefined,
  verdict: SupervisionVerdict
): HostedJudgment {
  return {
    verdict,
    slot: HOSTED,
    existing,
    granted: true,
    messageId: MESSAGE_ID,
    messageAt: MESSAGE_AT,
    recipient: ARCHITECT,
    floor: undefined,
    stage: "planning",
    ttlMinutes: 60
  };
}

test("a held mention on a hosted listener waits with its hold, then is delivered once when the hold ends", () => {
  const held: SupervisionFacts["reservation"] = {
    status: "held",
    reason: "workspace_paused"
  };
  const first = judgeSupervision(factsOf(undefined, HOSTED, held));
  assert.deepEqual(first, {
    action: "create",
    status: "waiting",
    reason: "workspace_paused"
  });
  const waiting: SupervisionRecord = {
    ...recordWith("waiting"),
    reason: "workspace_paused"
  };
  const still = judgeSupervision(factsOf(waiting, HOSTED, held));
  assert.deepEqual(still, {
    action: "update",
    status: "waiting",
    reason: "workspace_paused"
  });

  const granted = judgeSupervision(factsOf(waiting, HOSTED));
  assert.deepEqual(granted, NONE_LISTENING);
  assert.deepEqual(hostedCardsOf(judgmentOf(waiting, granted)), [CARD]);
  const started = hostedStartOf(startOf(fileWith(waiting), {}), DEPS);
  assert.equal(started.value.response.decision, "started");
  const record = (started.file as ThreadFile).supervision?.records[0];
  assert.equal(record?.status, "starting");
  assert.deepEqual(judgeSupervision(factsOf(record, HOSTED)), {
    action: "none",
    reason: "already_starting"
  });
});

test("a fresh candidate refused at the start waits with the reason, then is delivered once without a rewrite", () => {
  const paused = startOf(EMPTY, {
    facts: { ...READY_FACTS, paused: true }
  });
  const refused = hostedStartOf(paused, DEPS);
  assert.deepEqual(refused.value.response, {
    decision: "refused",
    reason: "paused"
  });
  const file = refused.file as ThreadFile;
  const card = file.supervision?.records[0];
  assert.equal(card?.status, "waiting");
  assert.equal(card?.reason, "paused");
  assert.equal(card?.stage, "planning");
  assert.equal(card?.messageAt, MESSAGE_AT);
  assert.equal(card?.expiresAt, LATER);

  const lasting = hostedStartOf(
    startOf(file, { facts: { ...READY_FACTS, paused: true } }),
    DEPS
  );
  assert.deepEqual(lasting.value.response, {
    decision: "refused",
    reason: "paused"
  });
  assert.equal(lasting.file, undefined);

  const granted = judgeSupervision(factsOf(card, HOSTED));
  assert.deepEqual(granted, NONE_LISTENING);
  const started = hostedStartOf(startOf(file, {}), DEPS);
  assert.equal(started.value.response.decision, "started");
  assert.equal(started.file?.supervision?.records[0]?.status, "starting");
  const again = hostedStartOf(startOf(started.file as ThreadFile, {}), DEPS);
  assert.equal(again.file, undefined);
});

type WaitRow = {
  name: string;
  patch: Partial<HostedStart>;
  decision: ReservationDecision;
  reason: string;
};

const WAIT_ROWS: readonly WaitRow[] = [
  {
    name: "the hosted listener is gone",
    patch: { slot: { ...HOSTED, hostedListening: false } as SlotFacts },
    decision: GRANTED,
    reason: "hosted_not_listening"
  },
  {
    name: "the policy is paused",
    patch: { facts: { ...READY_FACTS, paused: true } },
    decision: GRANTED,
    reason: "paused"
  },
  {
    name: "the policy is disabled",
    patch: { facts: { ...READY_FACTS, enabled: false } },
    decision: GRANTED,
    reason: "policy_disabled"
  },
  {
    name: "the cycle budget is exhausted",
    patch: {},
    decision: BUDGET_DECISION,
    reason: "budget_exhausted"
  },
  {
    name: "the reservation is held",
    patch: {},
    decision: HELD_DECISION,
    reason: "workspace_paused"
  }
];

for (const row of WAIT_ROWS) {
  test(
    "a fresh candidate refused because " + row.name + " waits with the reason",
    () => {
      const deps: HostedDeps = {
        judge: () => row.decision,
        apply: (file) => file
      };
      const refused = hostedStartOf(startOf(EMPTY, row.patch), deps);
      assert.deepEqual(refused.value.response, {
        decision: "refused",
        reason: row.reason
      });
      assert.equal(refused.file?.supervision?.records[0]?.status, "waiting");
      assert.equal(refused.file?.supervision?.records[0]?.reason, row.reason);
    }
  );
}

test("a waiting card left by a refusal is still a hosted candidate once listening", () => {
  const refused = hostedStartOf(
    startOf(EMPTY, { facts: { ...READY_FACTS, paused: true } }),
    DEPS
  );
  const card = refused.file?.supervision?.records[0];
  assert.deepEqual(hostedCardsOf(judgmentOf(card, NONE_LISTENING)), [CARD]);
});
