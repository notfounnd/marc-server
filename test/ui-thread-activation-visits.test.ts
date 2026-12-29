import assert from "node:assert/strict";
import test from "node:test";
import type { ThreadActivationView } from "../src/ui/types.js";
import { ThreadActivationStore } from "../src/ui/thread-activation-sync.js";
import {
  REFUSED_FAILURE,
  UNUSABLE_FAILURE
} from "./ui-thread-activation-failure-fixtures.js";

/** The reducer treats a view as opaque, so a named placeholder is enough to tell two views apart. */
function viewNamed(name: string): ThreadActivationView {
  return { name } as unknown as ThreadActivationView;
}

const VIEW_A = viewNamed("A");
const VIEW_B = viewNamed("B");

/** Thread A has a card action answered with a refusal, and a read after the answer has cleared its block. */
function refusedThenCleared(): ThreadActivationStore {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", { type: "actionStarted", actionKey: "card:m1:agent" });
  store.dispatch("ws:a", {
    type: "actionAnswered",
    issued: store.issued(),
    actionFailure: REFUSED_FAILURE
  });
  store.dispatch("ws:a", {
    type: "viewLoaded",
    seq: store.nextSeq(),
    view: VIEW_B
  });
  return store;
}

test("a blocked card with no view shows a failed read after the answer as an error with its failure", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", { type: "actionStarted", actionKey: "card:m1:agent" });
  store.dispatch("ws:a", { type: "actionAnswered", issued: store.issued() });
  store.open("ws:b");
  store.open("ws:a");
  const failed = store.dispatch("ws:a", {
    type: "readFailed",
    seq: store.nextSeq(),
    failure: UNUSABLE_FAILURE
  });

  assert.deepEqual(
    {
      status: failed.status,
      failure: failed.failure,
      phase: failed.phase,
      view: failed.view
    },
    {
      status: "error",
      failure: UNUSABLE_FAILURE,
      phase: "retrying",
      view: undefined
    }
  );
});

test("visit: returning to a thread starts loading, with no view from the earlier visit", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", {
    type: "viewLoaded",
    seq: store.nextSeq(),
    view: VIEW_A
  });
  store.open("ws:b");

  const back = store.open("ws:a");

  assert.deepEqual(
    { status: back.status, view: back.view, failure: back.failure },
    { status: "loading", view: undefined, failure: undefined }
  );
});

test("visit: a read started in an earlier visit is ignored after the return", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  const staleSeq = store.nextSeq();
  store.open("ws:b");
  store.open("ws:a");

  const after = store.dispatch("ws:a", {
    type: "viewLoaded",
    seq: staleSeq,
    view: VIEW_B
  });

  assert.deepEqual(
    { status: after.status, view: after.view },
    { status: "loading", view: undefined }
  );
});

test("visit: a blocked action survives the return, and its read after the answer clears it", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", { type: "actionStarted", actionKey: "card:m1:agent" });
  store.dispatch("ws:a", { type: "actionAnswered", issued: store.issued() });
  store.open("ws:b");

  const back = store.open("ws:a");
  const cleared = store.dispatch("ws:a", {
    type: "viewLoaded",
    seq: store.nextSeq(),
    view: VIEW_B
  });

  assert.deepEqual(
    {
      phase: back.phase,
      actionKey: back.actionKey,
      answeredAt: back.answeredAt
    },
    { phase: "awaitingRead", actionKey: "card:m1:agent", answeredAt: 0 }
  );
  assert.deepEqual(
    { phase: cleared.phase, view: cleared.view },
    { phase: undefined, view: VIEW_B }
  );
});

test("visit: opening the same thread again is not a new visit, so its view stays", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", {
    type: "viewLoaded",
    seq: store.nextSeq(),
    view: VIEW_A
  });

  const again = store.open("ws:a");

  assert.deepEqual(
    { status: again.status, view: again.view },
    { status: "ready", view: VIEW_A }
  );
});

test("visit: the failure of a read error with no view is dropped on the return", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", {
    type: "readFailed",
    seq: store.nextSeq(),
    failure: UNUSABLE_FAILURE
  });
  store.open("ws:b");

  const back = store.open("ws:a");

  assert.deepEqual(
    { status: back.status, failure: back.failure },
    { status: "loading", failure: undefined }
  );
});

test("visit: a new visit keeps the refusal while the action of its thread is still blocked", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", { type: "actionStarted", actionKey: "card:m1:agent" });
  store.dispatch("ws:a", {
    type: "actionAnswered",
    issued: store.issued(),
    actionFailure: REFUSED_FAILURE
  });
  store.open("ws:b");

  const back = store.open("ws:a");

  assert.deepEqual(
    { phase: back.phase, actionFailure: back.actionFailure },
    { phase: "awaitingRead", actionFailure: REFUSED_FAILURE }
  );
});

test("a refusal survives the read that clears its block, so the footer keeps its line", () => {
  const cleared = refusedThenCleared().model("ws:a");

  assert.deepEqual(
    { phase: cleared.phase, actionFailure: cleared.actionFailure },
    { phase: undefined, actionFailure: REFUSED_FAILURE }
  );
});

test("closing and reopening the panel keeps the refusal, since it is the same visit", () => {
  const store = refusedThenCleared();

  const reopened = store.open("ws:a");

  assert.equal(reopened.actionFailure, REFUSED_FAILURE);
});

test("a new visit drops the refusal when no action of its thread is blocked", () => {
  const store = refusedThenCleared();
  assert.equal(store.model("ws:a").actionFailure, REFUSED_FAILURE);
  store.open("ws:b");

  const back = store.open("ws:a");

  assert.equal(back.actionFailure, undefined);
});

test("the next card action clears the refusal before it starts", () => {
  const store = refusedThenCleared();
  assert.equal(store.model("ws:a").actionFailure, REFUSED_FAILURE);

  const started = store.dispatch("ws:a", {
    type: "actionStarted",
    actionKey: "card:m2:agent"
  });

  assert.equal(started.actionFailure, undefined);
});

test("a save, stage, lead or recover clears the refusal when it starts", () => {
  const store = refusedThenCleared();
  assert.equal(store.model("ws:a").actionFailure, REFUSED_FAILURE);

  const cleared = store.dispatch("ws:a", { type: "actionFailureCleared" });

  assert.equal(cleared.actionFailure, undefined);
});

test("a failed read after an answer without a refusal never becomes the action's refusal", () => {
  const store = new ThreadActivationStore();
  store.open("ws:a");
  store.dispatch("ws:a", { type: "actionStarted", actionKey: "card:m1:agent" });
  store.dispatch("ws:a", { type: "actionAnswered", issued: store.issued() });

  const failed = store.dispatch("ws:a", {
    type: "readFailed",
    seq: store.nextSeq(),
    failure: UNUSABLE_FAILURE
  });

  assert.deepEqual(
    { failure: failed.failure, actionFailure: failed.actionFailure },
    { failure: UNUSABLE_FAILURE, actionFailure: undefined }
  );
});

test("store: A keeps its blocked action across A to B and back, and B stays free", () => {
  const store = new ThreadActivationStore();
  const keyA = "ws:thread-a";
  const keyB = "ws:thread-b";
  store.dispatch(keyA, { type: "actionStarted", actionKey: "card:m1:agent" });
  store.dispatch(keyA, {
    type: "actionAnswered",
    issued: store.issued()
  });

  const onB = store.model(keyB);
  const backOnA = store.model(keyA);

  assert.deepEqual(
    {
      bPhase: onB.phase,
      aPhase: backOnA.phase,
      aActionKey: backOnA.actionKey
    },
    { bPhase: undefined, aPhase: "awaitingRead", aActionKey: "card:m1:agent" }
  );
});

test("store: reads take numbers in order and a write takes the next one", () => {
  const store = new ThreadActivationStore();

  const first = store.nextSeq();
  const second = store.nextSeq();
  const write = store.nextSeq();

  assert.deepEqual(
    { first, second, write, issued: store.issued() },
    { first: 1, second: 2, write: 3, issued: 3 }
  );
});

test("store: closing and reopening the panel keeps the action, since the store outlives the panel", () => {
  const store = new ThreadActivationStore();
  const key = "ws:thread-a";
  store.dispatch(key, { type: "actionStarted", actionKey: "permission:r1" });

  const reopened = store.model(key);

  assert.deepEqual(
    { phase: reopened.phase, actionKey: reopened.actionKey },
    { phase: "sending", actionKey: "permission:r1" }
  );
});
