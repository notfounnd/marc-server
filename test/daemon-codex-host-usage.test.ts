import assert from "node:assert/strict";
import test from "node:test";
import { NO_HOST_USE, isInUse } from "../src/core/codex-host-policy.js";
import {
  createHostUseLedger,
  type AdjustedUse
} from "../src/daemon/codex-host-usage.js";

const ADJUSTED: readonly AdjustedUse[] = [
  "queuedEntries",
  "pendingApprovals",
  "pendingReservations"
];

test("an empty ledger reports nothing in use", () => {
  assert.deepEqual(createHostUseLedger().useOf("ws"), NO_HOST_USE);
});

test("a running turn and each adjusted count put the host in use; the ledger never counts the controller link", () => {
  const ledger = createHostUseLedger();
  ledger.turnStarted("ws", "turn-1");
  assert.equal(ledger.useOf("ws").activeTurns, 1);
  assert.equal(isInUse(ledger.useOf("ws")), true);
  ledger.turnEnded("ws", "turn-1");
  assert.equal(isInUse(ledger.useOf("ws")), false);
  for (const field of ADJUSTED) {
    ledger.adjust("ws", field, 1);
    assert.equal(ledger.useOf("ws")[field], 1);
    ledger.adjust("ws", field, -1);
  }
  assert.equal(isInUse(ledger.useOf("ws")), false);
  assert.equal(ledger.useOf("ws").connections, 0);
});

test("a count never goes below zero, and a turn ends only once", () => {
  const ledger = createHostUseLedger();
  ledger.adjust("ws", "queuedEntries", -3);
  ledger.turnStarted("ws", "turn-1");
  ledger.turnStarted("ws", "turn-1");
  ledger.turnEnded("ws", "turn-1");
  ledger.turnEnded("ws", "turn-1");
  assert.deepEqual(ledger.useOf("ws"), NO_HOST_USE);
});

test("each workspace keeps its own counts, and clearing one leaves the others", () => {
  const ledger = createHostUseLedger();
  ledger.turnStarted("one", "turn-1");
  ledger.turnStarted("two", "turn-2");
  ledger.clear("one");
  assert.equal(ledger.useOf("one").activeTurns, 0);
  assert.equal(ledger.useOf("two").activeTurns, 1);
});
