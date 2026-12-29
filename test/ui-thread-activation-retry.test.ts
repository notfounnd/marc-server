import { UNUSABLE_FAILURE } from "./ui-thread-activation-failure-fixtures.js";
import assert from "node:assert/strict";
import test from "node:test";
import type { ThreadActivationView } from "../src/ui/types.js";
import {
  INITIAL_ACTIVATION,
  reduceActivation,
  retryDelayMs,
  type ActivationModel
} from "../src/ui/thread-activation-sync.js";

/** The reducer treats a view as opaque, so a named placeholder is enough to tell two views apart. */
function viewNamed(name: string): ThreadActivationView {
  return { name } as unknown as ThreadActivationView;
}

const VIEW_A = viewNamed("A");
const VIEW_B = viewNamed("B");

/** A model whose action was sent and answered, with the newest read before the answer numbered 1. */
function answeredModel(): ActivationModel {
  const sent = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  return reduceActivation(sent, { type: "actionAnswered", issued: 1 });
}

test("retrying: each failed read after the answer counts once, and the delays are 1, 2 and 4 seconds, then every 5", () => {
  const failing = [2, 3, 4, 5, 6].reduce(
    (model, seq) =>
      reduceActivation(model, {
        type: "readFailed",
        seq,
        failure: UNUSABLE_FAILURE
      }),
    answeredModel()
  );
  const delays = [1, 2, 3, 4, 5].map((count) => retryDelayMs(count));

  assert.equal(failing.failures, 5);
  assert.deepEqual(delays, [1_000, 2_000, 4_000, 5_000, 5_000]);
});

test("retrying: a read started after the answer that succeeds unblocks the card", () => {
  const retrying = reduceActivation(answeredModel(), {
    type: "readFailed",
    seq: 2,
    failure: UNUSABLE_FAILURE
  });
  const next = reduceActivation(retrying, {
    type: "viewLoaded",
    seq: 3,
    view: VIEW_B
  });

  assert.deepEqual(
    { phase: next.phase, actionKey: next.actionKey, view: next.view },
    { phase: undefined, actionKey: undefined, view: VIEW_B }
  );
});

test("retrying: a view written after the answer does not unblock the card; the read after it does", () => {
  const retrying = reduceActivation(answeredModel(), {
    type: "readFailed",
    seq: 2,
    failure: UNUSABLE_FAILURE
  });
  const written = reduceActivation(retrying, {
    type: "viewWritten",
    seq: 3,
    view: VIEW_B
  });
  const afterWrite = reduceActivation(written, {
    type: "viewLoaded",
    seq: 4,
    view: VIEW_A
  });

  assert.deepEqual(
    { phase: written.phase, failures: written.failures, view: written.view },
    { phase: "retrying", failures: 1, view: VIEW_B }
  );
  assert.deepEqual(
    { phase: afterWrite.phase, view: afterWrite.view },
    { phase: undefined, view: VIEW_A }
  );
});

test("a view written while a read is in flight is newer, so that read does not replace it", () => {
  const sent = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  const written = reduceActivation(sent, {
    type: "viewWritten",
    seq: 4,
    view: VIEW_B
  });
  const staleRead = reduceActivation(written, {
    type: "viewLoaded",
    seq: 3,
    view: VIEW_A
  });

  assert.equal(staleRead.view, VIEW_B);
});

test("a settled action leaves no failures or retry behind", () => {
  const failed = reduceActivation(answeredModel(), {
    type: "readFailed",
    seq: 2,
    failure: UNUSABLE_FAILURE
  });
  const settled = reduceActivation(failed, {
    type: "viewLoaded",
    seq: 3,
    view: VIEW_B
  });

  assert.deepEqual(
    { phase: settled.phase, failures: settled.failures },
    { phase: undefined, failures: 0 }
  );
});
