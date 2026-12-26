import assert from "node:assert/strict";
import test from "node:test";
import { requireProfile } from "../src/cli-open-profile.js";
import { OpenError } from "../src/cli-open-output.js";
import { launchPart, type LaunchInput } from "../src/daemon/session-launch.js";
import type { AgentProfileSummary, WorkspaceInfo } from "../src/core/types.js";

const WORKSPACE = { id: "ws-copy", rootPath: "C:/unused" } as WorkspaceInfo;
const NATIVE_ID = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";

function profileOf(client: string): AgentProfileSummary {
  return {
    id: "codex-software-architect",
    role: "architect",
    model: "gpt-6.1-sol",
    client,
    description: "Codex architect for the copy test."
  } as AgentProfileSummary;
}

/** A launch input for a profile of the given client, in the given slot state, with the given binding. */
function inputOf(client: string, state: string, binding?: object): LaunchInput {
  return {
    profile: profileOf(client),
    state: {
      state,
      details: {
        busy: false,
        listening: false,
        reason: "idle_no_call",
        pastConflict: false
      }
    },
    posted: true,
    binding
  } as unknown as LaunchInput;
}

test("an ended Codex session copies the resume line with its native id and no marc open command", () => {
  const part = launchPart(
    {} as never,
    WORKSPACE,
    "thread-copy",
    inputOf("codex", "ended", { nativeSessionId: NATIVE_ID })
  );
  assert.deepEqual(part, {
    copyCommand: {
      text: `codex --cd "C:/unused" --no-daemon --enable wake_on_agent_messages resume ${NATIVE_ID}`
    }
  });
});

test("a Codex binding whose native id is still pending is blocked with its own reason and no command", () => {
  const part = launchPart(
    {} as never,
    WORKSPACE,
    "thread-copy",
    inputOf("codex", "ended", {
      nativeSessionId: "pending:run-1",
      nativeSessionPending: true
    })
  );
  assert.deepEqual(part, { copyBlockedReason: "native_session_pending" });
});

test("an unbound Codex slot has neither a copy command nor a block reason", () => {
  const part = launchPart(
    {} as never,
    WORKSPACE,
    "thread-copy",
    inputOf("codex", "unbound")
  );
  assert.deepEqual(part, {});
});

test("an ended Codex session without a native id has no copy command", () => {
  const part = launchPart(
    {} as never,
    WORKSPACE,
    "thread-copy",
    inputOf("codex", "ended", {})
  );
  assert.deepEqual(part, {});
});

test("an open Codex session has no copy command, even with a native id", () => {
  const part = launchPart(
    {} as never,
    WORKSPACE,
    "thread-copy",
    inputOf("codex", "online", { nativeSessionId: NATIVE_ID })
  );
  assert.deepEqual(part, {});
});

test("a profile of an unknown client stays blocked as unsupported_client, with no command", () => {
  const part = launchPart(
    {} as never,
    WORKSPACE,
    "thread-copy",
    inputOf("gemini", "ended", { nativeSessionId: NATIVE_ID })
  );
  assert.deepEqual(part, { copyBlockedReason: "unsupported_client" });
});

test("marc open refuses a Codex profile before any slot is reserved", async () => {
  const profiles = async () => [profileOf("codex")];
  await assert.rejects(
    requireProfile(profiles, WORKSPACE, "codex-software-architect"),
    (error: unknown) =>
      error instanceof OpenError && String(error).includes("unsupported_client")
  );
});
