import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReservationRecord } from "../src/core/activation-reservation-types.js";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import { repliedAfter } from "../src/core/activation-supervision-replies.js";
import type { SlotFacts } from "../src/core/activation-supervision-types.js";
import type { ChatMessage } from "../src/core/types.js";
import {
  CLOSED_SLOT,
  QUEUE_SLOT,
  factsOf,
  recordWith
} from "./daemon-supervision-queue-fixtures.js";

const PRINCIPAL = "principal";
const ARCHITECT = "architect";

function message(id: string, agentId: string, timestamp: string): ChatMessage {
  return {
    id,
    threadId: "thread-h",
    timestamp,
    agentId,
    body: "",
    artifacts: []
  };
}

const MENTION_A = message("mention-a", PRINCIPAL, "2026-12-16T02:40:00.000Z");
const MENTION_B = message("mention-b", PRINCIPAL, "2026-12-16T02:43:48.000Z");
const MENTION_C = message("mention-c", PRINCIPAL, "2026-12-16T02:50:00.000Z");
const REPLY_A = message("reply-a", ARCHITECT, "2026-12-16T02:44:30.000Z");
const PLAIN_POST = message("plain-post", ARCHITECT, "2026-12-16T02:45:00.000Z");
const REPLY_B = message("reply-b", ARCHITECT, "2026-12-16T02:46:00.000Z");

/** A granted reservation of one mention for the architect, answered by the given post when there is one. */
function grantOf(
  mention: ChatMessage,
  answeredBy: string | undefined
): ReservationRecord {
  return {
    messageId: mention.id,
    recipient: ARCHITECT,
    author: PRINCIPAL,
    origin: "architect",
    holder: "architect-session",
    runId: "run-a",
    runIds: [],
    stage: "planning",
    status: "granted",
    granted: true,
    attempts: 0,
    cycleRole: "none",
    messageAt: mention.timestamp,
    answeredBy
  };
}

/** The slot while A's background turn runs: busy with a turn, and the queue does not listen. */
const RUNNING_SLOT = {
  ...QUEUE_SLOT,
  queueListening: false,
  details: { busy: true, listening: false }
} as SlotFacts;

test("the BT race: A's reply posted after B, before its confirm, does not answer B", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, REPLY_A],
    MENTION_B,
    ARCHITECT,
    [grantOf(MENTION_A, undefined)]
  );
  assert.equal(replied, false);
});

test("the same reply after its confirm still does not answer B", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, REPLY_A],
    MENTION_B,
    ARCHITECT,
    [grantOf(MENTION_A, "reply-a")]
  );
  assert.equal(replied, false);
});

test("a plain post with no open grant after B answers B", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, PLAIN_POST],
    MENTION_B,
    ARCHITECT,
    []
  );
  assert.equal(replied, true);
});

test("a post after B's own open grant answers B", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, REPLY_B],
    MENTION_B,
    ARCHITECT,
    [grantOf(MENTION_B, undefined)]
  );
  assert.equal(replied, true);
});

test("a post confirmed against A's own mention still answers A", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, REPLY_A],
    MENTION_A,
    ARCHITECT,
    [grantOf(MENTION_A, "reply-a")]
  );
  assert.equal(replied, true);
});

test("a grant for a mention posted after the post is not the stamp of that post", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, REPLY_A, MENTION_C],
    MENTION_B,
    ARCHITECT,
    [grantOf(MENTION_C, undefined)]
  );
  assert.equal(replied, true);
});

test("B waits busy while A's turn runs, then keeps its own card and is not superseded once the slot is free", () => {
  const replied = repliedAfter(
    [MENTION_A, MENTION_B, REPLY_A],
    MENTION_B,
    ARCHITECT,
    [grantOf(MENTION_A, undefined)]
  );
  assert.equal(replied, false);

  const whileRunning = judgeSupervision(factsOf(RUNNING_SLOT));
  assert.deepEqual(whileRunning, {
    action: "create",
    status: "waiting",
    reason: "busy"
  });

  const afterTurn = judgeSupervision(
    factsOf(CLOSED_SLOT, { status: "granted" }, recordWith("waiting"))
  );
  assert.deepEqual(afterTurn, {
    action: "update",
    status: "awaiting_confirmation",
    reason: undefined
  });
});
