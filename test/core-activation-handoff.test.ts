import assert from "node:assert/strict";
import test from "node:test";
import {
  HANDOFF_WINDOW_MS,
  handoffHolds,
  handoffsOf,
  withHandoffMarker,
  type HandoffMarker,
  type HandoffProof
} from "../src/core/activation-handoff.js";

const GRANT = "2026-11-18T12:00:00.000Z";
const GRANT_MS = Date.parse(GRANT);
const HOST = { pid: 300, startedAt: 5_000 };

function markerOf(overrides: Partial<HandoffMarker> = {}): HandoffMarker {
  return {
    runId: "run-1",
    messageId: "msg-1",
    nativeSessionId: "native-a",
    generation: 3,
    host: HOST,
    at: GRANT,
    ...overrides
  };
}

function proofOf(overrides: Partial<HandoffProof> = {}): HandoffProof {
  return {
    now: GRANT_MS + 1_000,
    nativeSessionId: "native-a",
    generation: 3,
    host: HOST,
    conflicts: 0,
    ...overrides
  };
}

/** The proof of a handoff: a grant holds the session until its window ends or its session changes underneath it. */
const PROOFS: { name: string; proof: HandoffProof; holds: boolean }[] = [
  {
    name: "inside its window, with the same session, generation and host",
    proof: proofOf(),
    holds: true
  },
  {
    name: "at the end of its window it no longer holds",
    proof: proofOf({ now: GRANT_MS + HANDOFF_WINDOW_MS }),
    holds: false
  },
  {
    name: "another session never inherits it",
    proof: proofOf({ nativeSessionId: "native-b" }),
    holds: false
  },
  {
    name: "a new host generation invalidates it",
    proof: proofOf({ generation: 4 }),
    holds: false
  },
  {
    name: "a replaced host process invalidates it",
    proof: proofOf({ host: { pid: 300, startedAt: 9_999 } }),
    holds: false
  },
  {
    name: "an unknown host never proves it",
    proof: proofOf({ host: undefined }),
    holds: false
  },
  {
    name: "a conflict on the session invalidates it",
    proof: proofOf({ conflicts: 1 }),
    holds: false
  },
  {
    name: "an identified call after the grant ends it: the session's own call takes over",
    proof: proofOf({ lastCallAt: GRANT_MS + 500 }),
    holds: false
  },
  {
    name: "an identified call from before the grant does not end it",
    proof: proofOf({ lastCallAt: GRANT_MS - 500 }),
    holds: true
  }
];

for (const row of PROOFS) {
  test(`a handoff marker holds ${row.name}`, () => {
    assert.equal(handoffHolds([markerOf()], row.proof), row.holds);
  });
}

test("a handoff with no generation known never holds, since the grant names its generation", () => {
  const proof = proofOf({ generation: undefined });
  assert.equal(handoffHolds([markerOf()], proof), false);
});

test("writing the same run twice keeps one marker, the first one: the write is idempotent by run", () => {
  const first = withHandoffMarker(undefined, markerOf(), GRANT_MS);
  const again = withHandoffMarker(
    first,
    markerOf({ at: "2026-11-18T12:00:30.000Z" }),
    GRANT_MS + 30_000
  );
  assert.deepEqual(again, first);
});

test("a write drops the markers whose window has passed, so the list stays bounded", () => {
  const old = markerOf({
    runId: "run-old",
    at: new Date(GRANT_MS - HANDOFF_WINDOW_MS - 1_000).toISOString()
  });
  const next = withHandoffMarker(
    [old],
    markerOf({ runId: "run-new" }),
    GRANT_MS
  );
  assert.deepEqual(
    next.map((entry) => entry.runId),
    ["run-new"]
  );
});

test("a stored list keeps its valid markers and skips a malformed one, so one bad entry removes nothing else", () => {
  const stored: unknown = [
    markerOf(),
    { runId: 7 },
    null,
    "not a marker",
    markerOf({ runId: "run-2" })
  ];
  assert.deepEqual(
    handoffsOf(stored).map((entry) => entry.runId),
    ["run-1", "run-2"]
  );
  assert.deepEqual(handoffsOf("absent"), []);
});
