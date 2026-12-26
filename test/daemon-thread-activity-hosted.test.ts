import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderActivitySection,
  type ActivityRecord,
  type ThreadActivitySnapshot
} from "../src/core/thread-activity-markdown.js";
import { supervisionCountsOf } from "../src/daemon/supervision-views.js";

type CountsInput = Parameters<typeof supervisionCountsOf>[0];

const HOSTED_TURN = { hosted: true };
const PROCESS_TURN = { pid: 4321 };
const AUTO_TURN = { auto: true };

function recordOf(status: string, turn: object): unknown {
  return {
    messageId: "message-1",
    recipient: "codex-architect",
    status,
    attempt: 1,
    turn
  };
}

function stateOf(records: unknown[]): CountsInput {
  return { records, floors: {} } as unknown as CountsInput;
}

function snapshotWith(supervision: object): ActivityRecord {
  return {
    status: "recorded",
    snapshot: {
      threadId: "thread-1",
      profiles: [],
      stages: [],
      policyRevision: null,
      pausedDuringThread: "never",
      conflicts: 0,
      supervision
    } as unknown as ThreadActivitySnapshot
  };
}

test("a hosted turn that reached done is counted as a hosted delivery", () => {
  const counts = supervisionCountsOf(stateOf([recordOf("done", HOSTED_TURN)]));
  assert.equal(counts.hostedDeliveries, 1);
});

test("a hosted turn that failed is a failure, never a hosted delivery", () => {
  const counts = supervisionCountsOf(
    stateOf([recordOf("done", HOSTED_TURN), recordOf("failed", HOSTED_TURN)])
  );
  assert.equal(counts.hostedDeliveries, 1);
  assert.equal(counts.failures, 1);
});

test("process and auto turns are not hosted deliveries", () => {
  const counts = supervisionCountsOf(
    stateOf([recordOf("done", PROCESS_TURN), recordOf("done", AUTO_TURN)])
  );
  assert.equal(counts.hostedDeliveries, undefined);
});

test("no hosted delivery leaves the count absent", () => {
  const counts = supervisionCountsOf(stateOf([]));
  assert.equal(counts.hostedDeliveries, undefined);
});

test("a hosted delivery count above zero gets its own line", () => {
  const section = renderActivitySection(
    snapshotWith({
      activations: 2,
      failures: 0,
      expired: 0,
      costUsd: 0,
      hostedDeliveries: 2
    })
  );
  assert.ok(section?.includes("Hosted deliveries: 2."));
});

test("an absent or zero hosted delivery count gets no line", () => {
  const absent = renderActivitySection(
    snapshotWith({ activations: 1, failures: 0, expired: 0, costUsd: 0 })
  );
  const zero = renderActivitySection(
    snapshotWith({
      activations: 1,
      failures: 0,
      expired: 0,
      costUsd: 0,
      hostedDeliveries: 0
    })
  );
  assert.equal(absent?.includes("Hosted deliveries"), false);
  assert.equal(zero?.includes("Hosted deliveries"), false);
});
