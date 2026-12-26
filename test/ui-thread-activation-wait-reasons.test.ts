import assert from "node:assert/strict";
import { test } from "node:test";
import { REJUDGE_WAITING_REASONS } from "../src/core/activation-supervision.js";
import {
  failureTitleKeyOf,
  waitTextOf
} from "../src/ui/thread-activation-waiting-model.js";

const UNLABELED = waitTextOf("no_such_wait_reason").title;

test("every reason a periodic re-judge can clear has its own wait text", () => {
  const unlabeled = Array.from(REJUDGE_WAITING_REASONS).filter(
    (reason) => waitTextOf(reason).title === UNLABELED
  );
  assert.deepEqual(unlabeled, []);
});

test("a queue delivery that fails has its own failure text, not the fallback", () => {
  assert.notEqual(
    failureTitleKeyOf("queue_unavailable"),
    failureTitleKeyOf("no_such_failure")
  );
});

test("an unknown or conflicting session says the mention is checked again on its own", () => {
  const detail =
    "Check its sessions in the sessions menu. The mention is checked again on its own.";
  assert.equal(waitTextOf("unknown").detail, detail);
  assert.equal(waitTextOf("conflict").detail, detail);
});
