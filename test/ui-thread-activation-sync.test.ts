import {
  REFUSED_FAILURE,
  UNUSABLE_FAILURE
} from "./ui-thread-activation-failure-fixtures.js";
import assert from "node:assert/strict";
import test from "node:test";
import type { ThreadActivationView } from "../src/ui/types.js";
import {
  INITIAL_ACTIVATION,
  reduceActivation,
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

test("idle: a read applies its view and nothing is blocked", () => {
  const next = reduceActivation(INITIAL_ACTIVATION, {
    type: "viewLoaded",
    seq: 1,
    view: VIEW_A
  });

  assert.deepEqual(
    { status: next.status, view: next.view, phase: next.phase },
    { status: "ready", view: VIEW_A, phase: undefined }
  );
});

test("idle: a failed read shows the error and drops the view", () => {
  const next = reduceActivation(INITIAL_ACTIVATION, {
    type: "readFailed",
    seq: 1,
    failure: UNUSABLE_FAILURE
  });

  assert.deepEqual(
    { status: next.status, view: next.view, failure: next.failure },
    { status: "error", view: undefined, failure: UNUSABLE_FAILURE }
  );
});

test("idle: an older read or failure never replaces a newer view", () => {
  const newer = reduceActivation(INITIAL_ACTIVATION, {
    type: "viewLoaded",
    seq: 2,
    view: VIEW_B
  });
  const olderView = reduceActivation(newer, {
    type: "viewLoaded",
    seq: 1,
    view: VIEW_A
  });
  const olderFailure = reduceActivation(olderView, {
    type: "readFailed",
    seq: 1,
    failure: UNUSABLE_FAILURE
  });

  assert.deepEqual(
    { view: olderFailure.view, status: olderFailure.status },
    { view: VIEW_B, status: "ready" }
  );
});

test("sending: a second click cannot start while an action is in flight", () => {
  const first = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  const second = reduceActivation(first, {
    type: "actionStarted",
    actionKey: "card:m2:agent"
  });

  assert.deepEqual(
    { phase: second.phase, actionKey: second.actionKey },
    { phase: "sending", actionKey: "card:m1:agent" }
  );
});

test("sending: a read started before the answer applies its view but keeps the card blocked", () => {
  const sent = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  const next = reduceActivation(sent, {
    type: "viewLoaded",
    seq: 1,
    view: VIEW_A
  });

  assert.deepEqual(
    { phase: next.phase, actionKey: next.actionKey, view: next.view },
    { phase: "sending", actionKey: "card:m1:agent", view: VIEW_A }
  );
});

test("sending: a failed read keeps the card blocked and schedules no retry", () => {
  const sent = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  const next = reduceActivation(sent, {
    type: "readFailed",
    seq: 1,
    failure: UNUSABLE_FAILURE
  });

  assert.deepEqual(
    { phase: next.phase, failures: next.failures },
    { phase: "sending", failures: 0 }
  );
});

test("awaiting read: the answer alone never unblocks the card", () => {
  const next = answeredModel();

  assert.deepEqual(
    {
      phase: next.phase,
      actionKey: next.actionKey,
      answeredAt: next.answeredAt
    },
    { phase: "awaitingRead", actionKey: "card:m1:agent", answeredAt: 1 }
  );
});

test("awaiting read: a read started before the answer does not unblock the card", () => {
  const next = reduceActivation(answeredModel(), {
    type: "viewLoaded",
    seq: 1,
    view: VIEW_A
  });

  assert.deepEqual(
    { phase: next.phase, actionKey: next.actionKey },
    { phase: "awaitingRead", actionKey: "card:m1:agent" }
  );
});

test("awaiting read: a read started after the answer unblocks the card and shows its view", () => {
  const next = reduceActivation(answeredModel(), {
    type: "viewLoaded",
    seq: 2,
    view: VIEW_B
  });

  assert.deepEqual(
    {
      phase: next.phase,
      actionKey: next.actionKey,
      view: next.view,
      failures: next.failures
    },
    { phase: undefined, actionKey: undefined, view: VIEW_B, failures: 0 }
  );
});

test("awaiting read: a view written after the answer refreshes the view but does not unblock; the read after it does", () => {
  const written = reduceActivation(answeredModel(), {
    type: "viewWritten",
    seq: 2,
    view: VIEW_B
  });
  const afterWrite = reduceActivation(written, {
    type: "viewLoaded",
    seq: 3,
    view: VIEW_A
  });

  assert.deepEqual(
    { phase: written.phase, view: written.view, latest: written.latest },
    { phase: "awaitingRead", view: VIEW_B, latest: 2 }
  );
  assert.deepEqual(
    { phase: afterWrite.phase, view: afterWrite.view },
    { phase: undefined, view: VIEW_A }
  );
});

test("awaiting read: a failed answer keeps its failure as the action's, and the card stays blocked", () => {
  const sent = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  const next = reduceActivation(sent, {
    type: "actionAnswered",
    issued: 1,
    actionFailure: UNUSABLE_FAILURE
  });

  assert.deepEqual(
    {
      phase: next.phase,
      actionFailure: next.actionFailure,
      failure: next.failure
    },
    {
      phase: "awaitingRead",
      actionFailure: UNUSABLE_FAILURE,
      failure: undefined
    }
  );
});

test("awaiting read: the read that clears the block keeps the action's failure", () => {
  const sent = reduceActivation(INITIAL_ACTIVATION, {
    type: "actionStarted",
    actionKey: "card:m1:agent"
  });
  const answered = reduceActivation(sent, {
    type: "actionAnswered",
    issued: 0,
    actionFailure: REFUSED_FAILURE
  });
  const cleared = reduceActivation(answered, {
    type: "viewLoaded",
    seq: 1,
    view: VIEW_A
  });

  assert.deepEqual(
    { phase: cleared.phase, actionFailure: cleared.actionFailure },
    { phase: undefined, actionFailure: REFUSED_FAILURE }
  );
});

test("awaiting read: a failed read started after the answer retries and keeps the view and the reason", () => {
  const withView = reduceActivation(answeredModel(), {
    type: "viewLoaded",
    seq: 1,
    view: VIEW_A
  });
  const next = reduceActivation(
    { ...withView, failure: UNUSABLE_FAILURE },
    { type: "readFailed", seq: 2, failure: UNUSABLE_FAILURE }
  );

  assert.deepEqual(
    {
      phase: next.phase,
      failures: next.failures,
      view: next.view,
      failure: next.failure,
      actionKey: next.actionKey
    },
    {
      phase: "retrying",
      failures: 1,
      view: VIEW_A,
      failure: UNUSABLE_FAILURE,
      actionKey: "card:m1:agent"
    }
  );
});
