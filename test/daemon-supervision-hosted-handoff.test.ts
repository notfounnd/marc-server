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
  type HostedJudgment
} from "../src/daemon/supervision-hosted-cards.js";
import {
  hostedStartOf,
  type HostedDeps,
  type HostedStart
} from "../src/daemon/supervision-hosted-start.js";
import type { HostedCard } from "../src/daemon/supervision-hosted-cards.js";

const ARCHITECT = "codex-architect";
const MESSAGE_ID = "message-1";
const MESSAGE_AT = "2026-11-17T10:00:00.000Z";
const NOW = "2026-11-17T12:00:00.000Z";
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

const GRANTED: ReservationDecision = {
  status: "granted",
  stage: "planning",
  write: true,
  records: [],
  debit: 1
};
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

function recordWith(status: SupervisionStatus): SupervisionRecord {
  return {
    messageId: MESSAGE_ID,
    messageAt: MESSAGE_AT,
    recipient: ARCHITECT,
    stage: "planning",
    status,
    createdAt: NOW,
    expiresAt: "2026-11-17T13:00:00.000Z",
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
  slot: SlotFacts
): SupervisionFacts {
  return {
    reservation: { status: "granted" },
    slot,
    existing,
    messageAt: MESSAGE_AT,
    floor: undefined
  };
}

function judgmentOf(
  existing: SupervisionRecord | undefined,
  verdict: SupervisionVerdict,
  slot: SlotFacts
): HostedJudgment {
  return {
    verdict,
    stage: "planning",
    ttlMinutes: 60,
    slot,
    existing,
    granted: true,
    messageId: MESSAGE_ID,
    messageAt: MESSAGE_AT,
    recipient: ARCHITECT,
    floor: undefined
  };
}

test("a mention taken while the hosted slot is transitional is delivered once when it listens", () => {
  const waiting: SupervisionRecord = {
    ...recordWith("waiting"),
    reason: "busy"
  };
  const pass = judgeSupervision(factsOf(waiting, HOSTED));
  assert.deepEqual(pass, NONE_LISTENING);
  assert.deepEqual(hostedCardsOf(judgmentOf(waiting, pass, HOSTED)), [CARD]);

  const started = hostedStartOf(startOf(fileWith(waiting), {}), DEPS);
  assert.equal(started.value.response.decision, "started");
  const after = started.file as ThreadFile;
  const record = after.supervision?.records[0];
  assert.equal(record?.status, "starting");

  const next = judgeSupervision(factsOf(record, HOSTED));
  assert.deepEqual(next, { action: "none", reason: "already_starting" });
  assert.deepEqual(hostedCardsOf(judgmentOf(record, next, HOSTED)), []);
  const again = hostedStartOf(startOf(after, {}), DEPS);
  assert.deepEqual(again.value.response, {
    decision: "refused",
    reason: "already_recorded"
  });
  assert.equal(again.file, undefined);
});

test("a delegated listener still supersedes a pending card", () => {
  const waiting = recordWith("waiting");
  const verdict = judgeSupervision(factsOf(waiting, DELEGATED));
  assert.deepEqual(verdict, {
    action: "update",
    status: "superseded",
    reason: "listening"
  });
  assert.deepEqual(hostedCardsOf(judgmentOf(waiting, verdict, DELEGATED)), []);
});

test("a superseded card is never delivered again", () => {
  const settled = fileWith(recordWith("superseded"));
  const refused = hostedStartOf(startOf(settled, {}), DEPS);
  assert.deepEqual(refused.value.response, {
    decision: "refused",
    reason: "already_recorded"
  });
  assert.equal(refused.file, undefined);
});

test("a refused start leaves the pending card waiting with the refusal reason", () => {
  const offline = { ...HOSTED, hostedListening: false } as SlotFacts;
  const refused = hostedStartOf(
    startOf(fileWith(recordWith("waiting")), { slot: offline }),
    DEPS
  );
  assert.deepEqual(refused.value.response, {
    decision: "refused",
    reason: "hosted_not_listening"
  });
  const card = refused.file?.supervision?.records[0];
  assert.equal(card?.status, "waiting");
  assert.equal(card?.reason, "hosted_not_listening");

  const lasting = hostedStartOf(
    startOf(refused.file as ThreadFile, { slot: offline }),
    DEPS
  );
  assert.deepEqual(lasting.value.response, {
    decision: "refused",
    reason: "hosted_not_listening"
  });
  assert.equal(lasting.file, undefined);
});

type RefusalRow = {
  name: string;
  patch: Partial<HostedStart>;
  reason: string;
};

const REFUSAL_ROWS: readonly RefusalRow[] = [
  {
    name: "the policy is paused",
    patch: { facts: { ...READY_FACTS, paused: true } },
    reason: "paused"
  },
  {
    name: "the policy is disabled",
    patch: { facts: { ...READY_FACTS, enabled: false } },
    reason: "policy_disabled"
  }
];

for (const row of REFUSAL_ROWS) {
  test(
    "a pending card of a refused start waits with its reason: " + row.name,
    () => {
      const refused = hostedStartOf(
        startOf(fileWith(recordWith("waiting")), row.patch),
        DEPS
      );
      assert.deepEqual(refused.value.response, {
        decision: "refused",
        reason: row.reason
      });
      assert.equal(refused.file?.supervision?.records[0]?.reason, row.reason);
    }
  );
}
