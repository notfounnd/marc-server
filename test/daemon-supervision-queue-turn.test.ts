import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionRecord
} from "../src/core/activation-supervision-types.js";
import {
  queueListeningOf,
  turnRunningOf
} from "../src/core/codex-queue-listening.js";
import type { CodexNativeFact } from "../src/core/process-table.js";
import type { SlotState } from "../src/core/session-slots.js";
import { hostedCardsOf } from "../src/daemon/supervision-hosted-cards.js";
import { NATIVE } from "./daemon-supervision-hosted-deliver-fixtures.js";
import {
  CLOSED_SLOT,
  QUEUE_SLOT,
  factsOf,
  judgmentOf,
  recordWith
} from "./daemon-supervision-queue-fixtures.js";

/** The daemon's own background run of the slot: an exec run owned by its pid, which is no TUI. */
const EXEC_RUN: CodexNativeFact = { pid: 500, startedAt: 6000, notTui: true };
/** The probe while the background turn runs: the daemon's supervised turn, with its owner alive. */
const TURN_PROBE: SlotState = {
  state: "online",
  details: {
    busy: true,
    listening: false,
    reason: "turn_running",
    pastConflict: false
  }
};
/** The probe once the background turn has ended: its owner is gone, so the session reads as ended. */
const ENDED_PROBE: SlotState = {
  state: "ended",
  details: {
    busy: false,
    listening: false,
    reason: "host_gone",
    pastConflict: false
  }
};

/** The queue predicate the supervision reads, for a probe and the natives of the host table. */
function queueOf(probe: SlotState, natives: CodexNativeFact[]): boolean {
  return queueListeningOf({
    policyEnabled: true,
    sameHost: true,
    client: "codex",
    nativeSessionId: NATIVE,
    nativePending: false,
    owner: { clientPid: 500, clientStartedAt: 6000 },
    natives,
    table: undefined,
    turnRunning: turnRunningOf(probe)
  });
}

/** The slot while the background turn runs: busy, its probe reads turn_running, and the queue does not listen. */
const DURING = {
  ...QUEUE_SLOT,
  queueListening: queueOf(TURN_PROBE, [EXEC_RUN]),
  details: { busy: true, listening: false }
} as SlotFacts;

test("a mention during a daemon background turn is not queue-delivered: it waits as busy, and no card starts", () => {
  assert.equal(DURING.queueListening, false);
  const verdict = judgeSupervision(factsOf(DURING));
  assert.deepEqual(verdict, {
    action: "create",
    status: "waiting",
    reason: "busy"
  });
  assert.deepEqual(hostedCardsOf(judgmentOf(undefined, verdict, DURING)), []);
});

test("after the turn ends, the waiting mention updates its one card to awaiting_confirmation, as on any ended slot, and the queue does not listen", () => {
  const waiting: SupervisionRecord = {
    ...recordWith("waiting"),
    reason: "busy"
  };
  assert.equal(queueOf(ENDED_PROBE, []), false);
  const verdict = judgeSupervision(factsOf(CLOSED_SLOT, undefined, waiting));
  assert.equal(verdict.action, "update");
  assert.equal(verdict.status, "awaiting_confirmation");
  assert.deepEqual(
    hostedCardsOf(judgmentOf(waiting, verdict, CLOSED_SLOT)),
    []
  );
});
