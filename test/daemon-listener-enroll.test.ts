import assert from "node:assert/strict";
import test from "node:test";
import type { ListenerState } from "../src/daemon/listener-file.js";
import { confirmStep, enrollStep } from "../src/daemon/listener-steps.js";
import {
  HELPER_A,
  HELPER_B,
  HOST_PID,
  HOST_START,
  NOW,
  PRINCIPAL,
  bindingOf,
  bindingsOf,
  confirmed,
  enrolled,
  enrollmentFor,
  fileWith
} from "./daemon-listener-step-fixtures.js";

test("two helpers enroll in one thread, and their enrollments stay apart", () => {
  const first = enrolled(fileWith(bindingOf()), HELPER_A, "enrollment-a");
  const second = enrollStep(
    first,
    enrollmentFor(HELPER_B),
    NOW,
    () => "enrollment-b"
  );
  const listeners = second.file?.listeners as ListenerState;
  assert.deepEqual(second.value, {
    decision: "enrolled",
    enrollmentId: "enrollment-b"
  });
  assert.deepEqual(
    listeners.enrollments.map((item) => [
      item.enrollmentId,
      item.helperSessionId
    ]),
    [
      ["enrollment-a", HELPER_A],
      ["enrollment-b", HELPER_B]
    ]
  );
});

test("only the slot's own session confirms, and only for the host that owns the slot", () => {
  const file = enrolled(fileWith(bindingOf()), HELPER_A, "enrollment-a");
  const byHelper = confirmStep(
    file,
    { principalSessionId: HELPER_A, enrollmentId: "enrollment-a" },
    bindingsOf(file),
    NOW
  );
  const otherHostFile = enrolled(
    fileWith(
      bindingOf({ owner: { clientPid: 4999, clientStartedAt: HOST_START } })
    ),
    HELPER_A,
    "enrollment-a"
  );
  const reusedPidFile = enrolled(
    fileWith(
      bindingOf({ owner: { clientPid: HOST_PID, clientStartedAt: 2000 } })
    ),
    HELPER_A,
    "enrollment-a"
  );
  const refusals = [otherHostFile, reusedPidFile].map(
    (item) =>
      confirmStep(
        item,
        { principalSessionId: PRINCIPAL, enrollmentId: "enrollment-a" },
        bindingsOf(item),
        NOW
      ).value
  );
  assert.deepEqual(byHelper.value, {
    decision: "refused",
    reason: "session_mismatch"
  });
  assert.deepEqual(refusals, [
    { decision: "refused", reason: "host_mismatch" },
    { decision: "refused", reason: "host_mismatch" }
  ]);
  const done = confirmed(file, "enrollment-a");
  assert.equal(done.listeners?.delegations[0]?.generation, 1);
  assert.equal(done.listeners?.enrollments.length, 0);
});
