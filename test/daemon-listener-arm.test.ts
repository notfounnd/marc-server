import assert from "node:assert/strict";
import test from "node:test";
import type { ProcessTableRead } from "../src/core/process-table.js";
import {
  DELEGATION_TTL_MS,
  ENROLLMENT_TTL_MS,
  waitHashOf
} from "../src/daemon/listener-file.js";
import {
  armStep,
  confirmStep,
  revokeStep
} from "../src/daemon/listener-steps.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  CODEX,
  HELPER_A,
  HELPER_B,
  HOST_PID,
  HOST_START,
  NOW,
  PRINCIPAL,
  WAITER_PID,
  armFacts,
  bindingOf,
  bindingsOf,
  confirmed,
  enrolled,
  fileWith
} from "./daemon-listener-step-fixtures.js";

/** A delegated file: one helper enrolled and confirmed by the principal. */
function delegatedFile(): ThreadFile {
  return confirmed(
    enrolled(fileWith(bindingOf()), HELPER_A, "enrollment-a"),
    "enrollment-a"
  );
}

test("a delegated helper arms on its own host, and each arm replaces the wait id before it", () => {
  const delegated = delegatedFile();
  const first = armStep(
    delegated,
    armFacts(),
    bindingsOf(delegated),
    NOW,
    () => "wait-one"
  );
  const after = first.file as ThreadFile;
  const second = armStep(
    after,
    armFacts(),
    bindingsOf(after),
    NOW,
    () => "wait-two"
  );
  const stored = second.file?.listeners?.delegations[0];
  assert.deepEqual(first.value, { decision: "armed", waitId: "wait-one" });
  assert.deepEqual(second.value, { decision: "armed", waitId: "wait-two" });
  assert.equal(stored?.waitHash, waitHashOf("wait-two"));
  assert.notEqual(stored?.waitHash, waitHashOf("wait-one"));
});

test("an arm is refused for another helper, another pid, a dead host, a reused host, and an old generation", () => {
  const delegated = delegatedFile();
  const bindings = bindingsOf(delegated);
  const deadTable: ProcessTableRead = {
    status: "available",
    rows: [{ pid: WAITER_PID, ppid: HOST_PID }]
  };
  const reusedTable: ProcessTableRead = {
    status: "available",
    rows: [
      { pid: WAITER_PID, ppid: HOST_PID },
      { pid: HOST_PID, ppid: 1, startedAt: HOST_START + 1 }
    ]
  };
  const oldGeneration = bindingsOf(fileWith(bindingOf({ generation: 2 })));
  const cases = [
    {
      facts: armFacts({ helperSessionId: HELPER_B }),
      bindings,
      reason: "delegation_not_live"
    },
    { facts: armFacts({ ppid: 4300 }), bindings, reason: "host_mismatch" },
    {
      facts: armFacts({ table: deadTable }),
      bindings,
      reason: "host_not_alive"
    },
    {
      facts: armFacts({ table: reusedTable }),
      bindings,
      reason: "host_not_alive"
    },
    {
      facts: armFacts(),
      bindings: oldGeneration,
      reason: "delegation_not_live"
    }
  ];
  const replies = cases.map(
    (item) => armStep(delegated, item.facts, item.bindings, NOW).value
  );
  assert.deepEqual(
    replies,
    cases.map((item) => ({ decision: "refused", reason: item.reason }))
  );
});

test("a revocation is for the delegation's principal, and a revoked delegation no longer arms", () => {
  const delegated = delegatedFile();
  const byHelper = revokeStep(
    delegated,
    { principalSessionId: HELPER_A, recipient: CODEX },
    NOW
  );
  const byPrincipal = revokeStep(
    delegated,
    { principalSessionId: PRINCIPAL, recipient: CODEX },
    NOW
  );
  const revokedFile = byPrincipal.file as ThreadFile;
  const afterRevoke = armStep(
    revokedFile,
    armFacts(),
    bindingsOf(revokedFile),
    NOW
  );
  assert.deepEqual(byHelper.value, {
    decision: "refused",
    reason: "not_principal"
  });
  assert.deepEqual(byPrincipal.value, { decision: "revoked" });
  assert.deepEqual(afterRevoke.value, {
    decision: "refused",
    reason: "delegation_not_live"
  });
});

test("an enrollment expires before its confirm, and a delegation expires before its arm", () => {
  const pending = enrolled(fileWith(bindingOf()), HELPER_A, "enrollment-a");
  const lateConfirm = confirmStep(
    pending,
    { principalSessionId: PRINCIPAL, enrollmentId: "enrollment-a" },
    bindingsOf(pending),
    NOW + ENROLLMENT_TTL_MS
  );
  const delegated = confirmed(pending, "enrollment-a");
  const lateArm = armStep(
    delegated,
    armFacts(),
    bindingsOf(delegated),
    NOW + DELEGATION_TTL_MS
  );
  assert.deepEqual(lateConfirm.value, {
    decision: "refused",
    reason: "enrollment_not_found"
  });
  assert.deepEqual(lateArm.value, {
    decision: "refused",
    reason: "delegation_not_live"
  });
});

test("a wait id is never stored: the file keeps only its hash", () => {
  const delegated = delegatedFile();
  const armed = armStep(
    delegated,
    armFacts(),
    bindingsOf(delegated),
    NOW,
    () => "wait-secret-value"
  );
  assert.doesNotMatch(JSON.stringify(armed.file), /wait-secret-value/);
});
