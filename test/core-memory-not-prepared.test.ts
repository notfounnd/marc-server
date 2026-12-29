import assert from "node:assert/strict";
import test from "node:test";
import { preparedInterpreterOf } from "../src/core/workspace-memory.js";

test("a prepare result without an interpreter is memory_not_prepared with the same message", () => {
  assert.throws(() => preparedInterpreterOf({}), {
    code: "memory_not_prepared",
    message: "Memory query interpretation model was not prepared."
  });
});

test("a prepared interpreter is returned unchanged", () => {
  assert.deepEqual(preparedInterpreterOf({ interpreter: "ready" }), "ready");
});
