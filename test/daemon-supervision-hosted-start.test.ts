import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReservationDecision } from "../src/core/activation-reservation-types.js";
import type {
  SlotFacts,
  SupervisionRecord,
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

const LISTENING: SlotFacts = {
  hostedListening: true,
  sameHost: true
} as SlotFacts;

const EMPTY_FILE = {
  slots: {},
  supervision: { records: [], floors: {} }
} as unknown as ThreadFile;

const RECORD: SupervisionRecord = {
  messageId: MESSAGE_ID,
  messageAt: MESSAGE_AT,
  recipient: ARCHITECT,
  stage: "planning",
  status: "waiting",
  createdAt: NOW,
  expiresAt: NOW,
  attempt: 0
};

const SETTLED: SupervisionRecord = { ...RECORD, status: "superseded" };
const FILE_WITH_SETTLED = {
  slots: {},
  supervision: { records: [SETTLED], floors: {} }
} as unknown as ThreadFile;

const FILE_WITH_FLOOR = {
  slots: {},
  supervision: {
    records: [],
    floors: { [ARCHITECT]: "2026-11-18T00:00:00.000Z" }
  }
} as unknown as ThreadFile;

const GRANTED: ReservationDecision = {
  status: "granted",
  stage: "planning",
  write: true,
  records: [],
  debit: 1
};

const BASE: HostedStart = {
  card: CARD,
  file: EMPTY_FILE,
  facts: READY_FACTS,
  slot: LISTENING,
  turn: { status: "authorized", turnTimeoutMinutes: 30 } as TurnTimeoutRead,
  generation: 2,
  graced: false,
  runId: "run-1",
  now: NOW
};

const JUDGMENT: HostedJudgment = {
  stage: "planning",
  ttlMinutes: 60,
  verdict: { action: "none", reason: "listening" } as SupervisionVerdict,
  slot: LISTENING,
  existing: undefined,
  granted: true,
  messageId: MESSAGE_ID,
  messageAt: MESSAGE_AT,
  recipient: ARCHITECT,
  floor: undefined
};

type CandidateRow = {
  name: string;
  patch: Partial<HostedJudgment>;
  expected: HostedCard[];
};

const CANDIDATE_ROWS: readonly CandidateRow[] = [
  {
    name: "a hosted listener with no card is a candidate",
    patch: {},
    expected: [CARD]
  },
  {
    name: "a pending card of a granted mention is a candidate",
    patch: { existing: RECORD },
    expected: [CARD]
  },
  {
    name: "a settled card of the pair is not a candidate",
    patch: { existing: SETTLED },
    expected: []
  },
  {
    name: "a slot that is not hosted-listening is not a candidate",
    patch: { slot: { ...LISTENING, hostedListening: false } as SlotFacts },
    expected: []
  },
  {
    name: "a slot with no judged facts is not a candidate",
    patch: { slot: undefined },
    expected: []
  },
  {
    name: "a verdict other than listening is not a candidate",
    patch: { verdict: { action: "none", reason: "replied" } },
    expected: []
  },
  {
    name: "a card verdict is not a candidate",
    patch: {
      verdict: {
        action: "create",
        status: "awaiting_confirmation"
      } as SupervisionVerdict
    },
    expected: []
  },
  {
    name: "a mention that was not granted is not a candidate",
    patch: { granted: false },
    expected: []
  },
  {
    name: "a mention below the recipient floor is not a candidate",
    patch: { floor: "2026-11-18T00:00:00.000Z" },
    expected: []
  }
];

for (const row of CANDIDATE_ROWS) {
  test(`hosted candidate: ${row.name}`, () => {
    assert.deepEqual(
      hostedCardsOf({ ...JUDGMENT, ...row.patch }),
      row.expected
    );
  });
}

type Calls = { judge: number; apply: number };

function doublesOf(decision: ReservationDecision, calls: Calls): HostedDeps {
  return {
    judge: () => {
      calls.judge += 1;
      return decision;
    },
    apply: (file) => {
      calls.apply += 1;
      return file;
    }
  };
}

test("hosted start: a granted mention is debited once and starts hosted", () => {
  const calls: Calls = { judge: 0, apply: 0 };
  const result = hostedStartOf(BASE, doublesOf(GRANTED, calls));
  assert.deepEqual(result.value.response, {
    decision: "started",
    runId: "run-1",
    attempt: 1,
    mode: "resume"
  });
  const started = result.file?.supervision?.records[0];
  assert.equal(started?.status, "starting");
  assert.equal(started?.runId, "run-1");
  assert.equal(started?.attempt, 1);
  assert.equal(started?.turn?.hosted, true);
  assert.equal(started?.turn?.mode, "resume");
  assert.equal(started?.turn?.continuation, false);
  assert.equal(started?.turn?.generation, 2);
  assert.equal(calls.judge, 1);
  assert.equal(calls.apply, 1);
});

type RefusalRow = {
  name: string;
  patch: Partial<HostedStart>;
  decision?: ReservationDecision;
  reason: string;
  judge: number;
  apply: number;
};

const REFUSAL_ROWS: readonly RefusalRow[] = [
  {
    name: "a settled record of the pair already exists",
    patch: { file: FILE_WITH_SETTLED },
    reason: "already_recorded",
    judge: 0,
    apply: 0
  },
  {
    name: "the mention is below the recipient floor",
    patch: { file: FILE_WITH_FLOOR },
    reason: "below_floor",
    judge: 0,
    apply: 0
  }
];
for (const row of REFUSAL_ROWS) {
  test(`hosted start refused without a write: ${row.name}`, () => {
    const calls: Calls = { judge: 0, apply: 0 };
    const result = hostedStartOf(
      { ...BASE, ...row.patch },
      doublesOf(row.decision ?? GRANTED, calls)
    );
    assert.deepEqual(result.value.response, {
      decision: "refused",
      reason: row.reason
    });
    assert.equal(result.file, undefined);
    assert.equal(calls.judge, row.judge);
    assert.equal(calls.apply, row.apply);
  });
}
