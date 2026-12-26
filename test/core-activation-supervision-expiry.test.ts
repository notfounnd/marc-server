import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expireState,
  isDue
} from "../src/core/activation-supervision-records.js";
import type {
  SupervisionRecord,
  SupervisionState
} from "../src/core/activation-supervision-types.js";

const MESSAGE_AT = "2026-11-17T10:00:00.000Z";
const EXPIRES_AT = "2026-11-17T12:00:00.000Z";
const BEFORE = "2026-11-17T11:59:59.999Z";

function recordWith(status: SupervisionRecord["status"]): SupervisionRecord {
  return {
    messageId: "message-1",
    messageAt: MESSAGE_AT,
    recipient: "architect-a",
    stage: "planning",
    status,
    createdAt: MESSAGE_AT,
    expiresAt: EXPIRES_AT,
    attempt: 0
  };
}

function stateWith(record: SupervisionRecord): SupervisionState {
  return { records: [record], floors: {} };
}

test("a waiting card is due at its deadline, and expiry marks it expired", () => {
  assert.equal(isDue(recordWith("waiting"), BEFORE), false);
  assert.equal(isDue(recordWith("waiting"), EXPIRES_AT), true);
  const expired = expireState(stateWith(recordWith("waiting")), EXPIRES_AT);
  assert.equal(expired.records[0]?.status, "expired");
});

test("a card before its deadline, or a running card past it, keeps the same state", () => {
  const waiting = stateWith(recordWith("waiting"));
  const running = stateWith(recordWith("running"));
  assert.equal(expireState(waiting, BEFORE), waiting);
  assert.equal(expireState(running, EXPIRES_AT), running);
});
