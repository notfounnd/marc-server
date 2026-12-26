import assert from "node:assert/strict";
import test from "node:test";
import type { TokenCount } from "../src/core/thread-activity-markdown.js";
import type { TokenTotalsRecord } from "../src/core/session-slots.js";
import type {
  SupervisionRecord,
  SupervisionStatus
} from "../src/core/activation-supervision-types.js";
import {
  supervisionCardsOf,
  supervisionCountsOf,
  tokenCountOf
} from "../src/daemon/supervision-views.js";

const T0 = "2026-11-10T12:00:00.000Z";
const CODEX_TURN: TokenTotalsRecord = {
  input: 19000,
  cachedInput: 17500,
  output: 400
};
const ZERO_TURN: TokenTotalsRecord = { input: 0, cachedInput: 0, output: 0 };

function record(overrides: {
  messageId: string;
  status: SupervisionStatus;
  attempt?: number;
  outcome?: object;
}): SupervisionRecord {
  return {
    recipient: "codex-software-architect",
    stage: "planning",
    expiresAt: T0,
    attempt: 1,
    ...overrides
  } as unknown as SupervisionRecord;
}

const COUNT_CASES: Array<
  [string, TokenTotalsRecord | undefined, TokenCount | undefined]
> = [
  [
    "a counted turn sums input and output, cached is a subset",
    CODEX_TURN,
    { total: 19400, cached: 17500 }
  ],
  ["a counted zero stays a zero", ZERO_TURN, { total: 0, cached: 0 }],
  ["an absent count stays absent", undefined, undefined]
];

for (const [name, tokens, expected] of COUNT_CASES) {
  test(`tokenCountOf: ${name}`, () => {
    assert.deepEqual(tokenCountOf(tokens), expected);
  });
}

test("a failed Codex card carries its tokens and no dollar cost", () => {
  const views = supervisionCardsOf({
    records: [
      record({
        messageId: "msg_codex_failed",
        status: "failed",
        outcome: { denials: 0, tokens: CODEX_TURN }
      })
    ],
    floors: {}
  });
  assert.deepEqual(
    views.map((view) => view.tokens),
    [{ total: 19400, cached: 17500 }]
  );
  assert.deepEqual(
    views.map((view) => "costUsd" in view),
    [false]
  );
});

test("a failed card without a counted turn has no tokens field, never a zero", () => {
  const views = supervisionCardsOf({
    records: [
      record({
        messageId: "msg_no_count",
        status: "failed",
        outcome: { denials: 0 }
      })
    ],
    floors: {}
  });
  assert.deepEqual(
    views.map((view) => "tokens" in view),
    [false]
  );
});

test("a thread with no counted tokens has no tokens total", () => {
  const counts = supervisionCountsOf({
    records: [
      record({
        messageId: "msg_claude",
        status: "done",
        attempt: 1,
        outcome: { denials: 0, costUsd: 0.5 }
      })
    ],
    floors: {}
  });
  assert.deepEqual(counts, {
    activations: 1,
    failures: 0,
    expired: 0,
    costUsd: 0.5
  });
});

test("the Codex tokens sum apart from the Claude dollars, and neither adds to the other", () => {
  const counts = supervisionCountsOf({
    records: [
      record({
        messageId: "msg_claude",
        status: "done",
        attempt: 1,
        outcome: { denials: 0, costUsd: 0.5 }
      }),
      record({
        messageId: "msg_codex_done",
        status: "done",
        attempt: 2,
        outcome: { denials: 0, tokens: CODEX_TURN }
      }),
      record({
        messageId: "msg_codex_failed",
        status: "failed",
        attempt: 1,
        outcome: { denials: 0, tokens: CODEX_TURN }
      })
    ],
    floors: {}
  });
  assert.deepEqual(counts, {
    activations: 4,
    failures: 1,
    expired: 0,
    costUsd: 0.5,
    tokens: { total: 38800, cached: 35000 }
  });
});
