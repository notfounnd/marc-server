import assert from "node:assert/strict";
import test from "node:test";
import { renderActivitySection } from "../src/core/thread-activity-markdown.js";

const DOLLAR_LINE_CLAUDE_ONLY =
  "Supervisor: 1 activation(s), 0 failure(s), 0 expired card(s), estimated cost at API prices USD 0.5000.";
const DOLLAR_LINE_ZERO =
  "Supervisor: 1 activation(s), 0 failure(s), 0 expired card(s), estimated cost at API prices USD 0.0000.";
const TOKEN_LINE =
  "Supervisor tokens (Codex, not dollars): 19400 total, of which 17500 cached.";

/** A recorded activity section for a thread whose supervisor counts are the given ones. */
function sectionOf(supervision: object): string {
  const input = {
    status: "recorded" as const,
    snapshot: {
      threadId: "thread-1",
      profiles: [],
      stages: [],
      policyRevision: null,
      pausedDuringThread: "never" as const,
      conflicts: 0,
      supervision
    }
  };
  return (
    renderActivitySection(
      input as Parameters<typeof renderActivitySection>[0]
    ) ?? ""
  );
}

const CASES: Array<[string, object, string[], string[]]> = [
  [
    "a Codex-only thread writes the token line, and the dollar line keeps its shape",
    {
      activations: 1,
      failures: 0,
      expired: 0,
      costUsd: 0,
      tokens: { total: 19400, cached: 17500 }
    },
    [TOKEN_LINE, DOLLAR_LINE_ZERO],
    []
  ],
  [
    "a Claude-only thread writes no token line",
    { activations: 1, failures: 0, expired: 0, costUsd: 0.5 },
    [DOLLAR_LINE_CLAUDE_ONLY],
    ["Supervisor tokens"]
  ]
];

for (const [name, supervision, present, absent] of CASES) {
  test(`Activity tokens: ${name}`, () => {
    const section = sectionOf(supervision);
    assert.deepEqual(
      present.filter((line) => !section.includes(line)),
      []
    );
    assert.deepEqual(
      absent.filter((line) => section.includes(line)),
      []
    );
  });
}

test("the Codex tokens never change the dollar line of a mixed thread", () => {
  const section = sectionOf({
    activations: 1,
    failures: 0,
    expired: 0,
    costUsd: 0.5,
    tokens: { total: 19400, cached: 17500 }
  });
  assert.equal(section.includes(DOLLAR_LINE_CLAUDE_ONLY), true);
  assert.equal(section.includes(TOKEN_LINE), true);
  assert.equal(section.includes("19400 total, of which 17500 cached"), true);
});
