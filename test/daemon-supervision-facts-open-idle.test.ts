import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlotDetails, SlotState } from "../src/core/session-slots.js";
import { judgedProbeOf } from "../src/daemon/supervision-facts.js";

const DETAILS: SlotDetails = {
  busy: false,
  listening: false,
  reason: "idle_no_call",
  pastConflict: false
};

function probeOf(reason: string): SlotState {
  return { state: "unknown", details: { ...DETAILS, reason } };
}

test("an idle or lapsed open Codex session judges as an online session that does not listen", () => {
  const judged = {
    state: "online",
    details: { ...DETAILS, reason: "resume_process_found" }
  };
  assert.deepEqual(judgedProbeOf(probeOf("idle_no_call")), judged);
  assert.deepEqual(judgedProbeOf(probeOf("lease_expired_host_alive")), judged);
});

test("other unknown reasons keep the unknown reading, and the probe is not changed", () => {
  const other = probeOf("table_unavailable");
  assert.equal(judgedProbeOf(other), other);
  const idle = probeOf("idle_no_call");
  judgedProbeOf(idle);
  assert.equal(idle.state, "unknown");
  assert.equal(idle.details.reason, "idle_no_call");
});
