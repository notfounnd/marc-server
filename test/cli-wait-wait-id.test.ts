import assert from "node:assert/strict";
import test from "node:test";
import { parseWaitInput, type WaitValues } from "../src/cli-wait-command.js";

const BASE: WaitValues = {
  thread: "thread-x",
  mention: "codex-software-architect",
  since: "msg_1"
};

test("a delegated wait names no session, so the environment default never applies to it", () => {
  const input = parseWaitInput({ ...BASE, "wait-id": "wait-1" }, "env-session");
  assert.deepEqual([input.waitId, input.sessionId], ["wait-1", undefined]);
});

test("a delegated wait refuses an explicit session", () => {
  const values = { ...BASE, "wait-id": "wait-1", session: "session-x" };
  assert.throws(
    () => parseWaitInput(values, undefined),
    /cannot be combined with --session/
  );
});

test("a manual wait keeps its session and carries no wait id", () => {
  const input = parseWaitInput({ ...BASE, session: "session-x" }, undefined);
  assert.deepEqual([input.waitId, input.sessionId], [undefined, "session-x"]);
});
