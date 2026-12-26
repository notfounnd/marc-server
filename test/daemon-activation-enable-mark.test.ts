import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  SupervisionRecord,
  SupervisionState
} from "../src/core/activation-supervision-types.js";
import {
  afterEnableMark,
  BEFORE_ENABLE,
  expirePendingBeforeMark,
  isAtOrBeforeMark,
  type Stamped
} from "../src/daemon/activation-enable-mark.js";
import type {
  EnableMark,
  ThreadActivity
} from "../src/daemon/activation-file.js";

const FIRST: Stamped = { id: "msg_a", timestamp: "2026-11-10T12:00:00.000Z" };
const SECOND_MESSAGE: Stamped = {
  id: "msg_b",
  timestamp: "2026-11-10T12:01:00.000Z"
};
const THIRD: Stamped = { id: "msg_c", timestamp: "2026-11-10T12:02:00.000Z" };
const MESSAGES: Stamped[] = [FIRST, SECOND_MESSAGE, THIRD];

const MARK_AT_SECOND: EnableMark = {
  messageId: "msg_b",
  at: "2026-11-10T12:01:00.000Z"
};

const UNMARKED: ThreadActivity = {
  authorizedRevision: "rev-1",
  authorizedHash: "hash-1",
  currentStage: "planning",
  stages: {}
};

const MARKED: ThreadActivity = {
  ...UNMARKED,
  enabled: true,
  enabledThrough: MARK_AT_SECOND
};

function recordOf(
  overrides: Pick<
    SupervisionRecord,
    "messageId" | "messageAt" | "recipient" | "status"
  >
): SupervisionRecord {
  return {
    stage: "planning",
    createdAt: "2026-11-10T11:59:00.000Z",
    expiresAt: "2026-11-11T11:59:00.000Z",
    attempt: 0,
    ...overrides
  };
}

test("a message listed at or before the marked message is before the mark, and a later one is not", () => {
  assert.equal(isAtOrBeforeMark(MESSAGES, MARK_AT_SECOND, FIRST), true);
  assert.equal(
    isAtOrBeforeMark(MESSAGES, MARK_AT_SECOND, SECOND_MESSAGE),
    true
  );
  assert.equal(isAtOrBeforeMark(MESSAGES, MARK_AT_SECOND, THIRD), false);
});

test("when both are listed, the position in CHAT.md decides even if the timestamps disagree", () => {
  const earlierInstant: Stamped = {
    id: "msg_c",
    timestamp: "2026-11-10T12:00:00.000Z"
  };
  const listed: Stamped[] = [SECOND_MESSAGE, earlierInstant];
  assert.equal(isAtOrBeforeMark(listed, MARK_AT_SECOND, earlierInstant), false);
});

test("when the marked message is no longer listed, the instant of the message decides", () => {
  const mark: EnableMark = {
    messageId: "msg_gone",
    at: "2026-11-10T12:01:30.000Z"
  };
  assert.equal(isAtOrBeforeMark(MESSAGES, mark, FIRST), true);
  assert.equal(isAtOrBeforeMark(MESSAGES, mark, THIRD), false);
});

test("a mark without a message id, from a thread with no messages, is decided by the instant", () => {
  const mark: EnableMark = { at: "2026-11-10T12:01:30.000Z" };
  assert.equal(isAtOrBeforeMark(MESSAGES, mark, SECOND_MESSAGE), true);
  assert.equal(isAtOrBeforeMark(MESSAGES, mark, THIRD), false);
});

test("a timestamp that does not parse counts as before the mark, so it never revives an old mention", () => {
  const broken: Stamped = { id: "msg_broken", timestamp: "not-a-date" };
  assert.equal(isAtOrBeforeMark(MESSAGES, MARK_AT_SECOND, broken), true);
});

test("the mentions after the mark are kept, and without a mark every mention is kept", () => {
  const before = { message: FIRST };
  const after = { message: THIRD };
  const items = [before, after];
  assert.deepEqual(afterEnableMark(items, MESSAGES, MARKED), [after]);
  assert.deepEqual(afterEnableMark(items, MESSAGES, UNMARKED), items);
  assert.deepEqual(afterEnableMark(items, MESSAGES, undefined), items);
});

test("only the pending cards at or before the mark expire, with before_enable, and the floor moves past them", () => {
  const state: SupervisionState = {
    floors: {},
    records: [
      recordOf({
        messageId: FIRST.id,
        messageAt: FIRST.timestamp,
        recipient: "agent-a",
        status: "awaiting_confirmation"
      }),
      recordOf({
        messageId: SECOND_MESSAGE.id,
        messageAt: SECOND_MESSAGE.timestamp,
        recipient: "agent-a",
        status: "waiting"
      }),
      recordOf({
        messageId: THIRD.id,
        messageAt: THIRD.timestamp,
        recipient: "agent-b",
        status: "waiting"
      }),
      recordOf({
        messageId: FIRST.id,
        messageAt: FIRST.timestamp,
        recipient: "agent-b",
        status: "starting"
      }),
      recordOf({
        messageId: FIRST.id,
        messageAt: FIRST.timestamp,
        recipient: "agent-c",
        status: "done"
      })
    ]
  };
  const next = expirePendingBeforeMark(state, MESSAGES, MARK_AT_SECOND);
  assert.deepEqual(
    next.records.map((record) => record.status),
    ["expired", "expired", "waiting", "starting", "done"]
  );
  assert.deepEqual(
    next.records.map((record) => record.reason),
    [BEFORE_ENABLE, BEFORE_ENABLE, undefined, undefined, undefined]
  );
  assert.deepEqual(next.floors, { "agent-a": SECOND_MESSAGE.timestamp });
});

test("a state with nothing pending before the mark is returned as it is", () => {
  const state: SupervisionState = {
    floors: {},
    records: [
      recordOf({
        messageId: FIRST.id,
        messageAt: FIRST.timestamp,
        recipient: "agent-a",
        status: "done"
      })
    ]
  };
  assert.equal(expirePendingBeforeMark(state, MESSAGES, MARK_AT_SECOND), state);
});
