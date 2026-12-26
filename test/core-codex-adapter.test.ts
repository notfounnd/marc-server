import assert from "node:assert/strict";
import test from "node:test";
import {
  codexAppServerAdapter,
  codexFailureReason,
  type AppServerEnding,
  type AppServerOutcome
} from "../src/core/codex-adapter.js";
import { adapterFor, claudeCodeAdapter } from "../src/core/client-adapters.js";
import { clientOf } from "../src/core/agent-launch.js";
import { supervisedTurnPrompt } from "../src/core/turn-prompt.js";
import { versionOfText } from "../src/daemon/codex-executable.js";
import { codexTurnEnv } from "../src/daemon/codex-turn-env.js";

const COMPLETED_ENDING: AppServerEnding = {
  outcome: "completed",
  mode: "new",
  timedOut: false
};

/** Each ending the App Server can report, with the failure reason the card must record. */
const ENDINGS: {
  name: string;
  outcome: AppServerOutcome;
  mode: "new" | "resume";
  timedOut: boolean;
  reason: string | undefined;
}[] = [
  {
    name: "completed is a success",
    outcome: "completed",
    mode: "new",
    timedOut: false,
    reason: undefined
  },
  {
    name: "a failed turn is an error",
    outcome: "failed",
    mode: "new",
    timedOut: false,
    reason: "error"
  },
  {
    name: "an interrupt without the deadline is an error",
    outcome: "interrupted",
    mode: "new",
    timedOut: false,
    reason: "error"
  },
  {
    name: "an interrupt at the deadline is a timeout",
    outcome: "interrupted",
    mode: "new",
    timedOut: true,
    reason: "timeout"
  },
  {
    name: "a killed transport at the deadline is a timeout",
    outcome: "transport_closed",
    mode: "new",
    timedOut: true,
    reason: "timeout"
  },
  {
    name: "an end of the transport is a crash",
    outcome: "transport_closed",
    mode: "new",
    timedOut: false,
    reason: "crashed"
  },
  {
    name: "an active writer is its own reason",
    outcome: "active_writer",
    mode: "resume",
    timedOut: false,
    reason: "active_writer"
  },
  {
    name: "an unrecorded thread id is an error",
    outcome: "thread_id_not_recorded",
    mode: "new",
    timedOut: false,
    reason: "error"
  },
  {
    name: "a thread that cannot be resumed is a missing session",
    outcome: "thread_open_failed",
    mode: "resume",
    timedOut: false,
    reason: "session_not_found"
  },
  {
    name: "a thread that cannot be started is an error",
    outcome: "thread_open_failed",
    mode: "new",
    timedOut: false,
    reason: "error"
  },
  {
    name: "an unknown status is an error",
    outcome: "unknown_status",
    mode: "new",
    timedOut: false,
    reason: "error"
  },
  {
    name: "a turn that did not start is an error",
    outcome: "turn_start_failed",
    mode: "new",
    timedOut: false,
    reason: "error"
  }
];

for (const row of ENDINGS) {
  test(`codex ending: ${row.name}`, () => {
    const reason = codexFailureReason({
      outcome: row.outcome,
      mode: row.mode,
      timedOut: row.timedOut
    });
    assert.equal(reason, row.reason);
  });
}

test("a completed ending is the only success", () => {
  assert.equal(codexFailureReason(COMPLETED_ENDING), undefined);
});

test("the Codex adapter is the App Server adapter for the codex client", () => {
  assert.equal(adapterFor("codex"), codexAppServerAdapter);
  assert.equal(codexAppServerAdapter.kind, "app_server");
  assert.equal(clientOf({ model: "gpt-6.1-sol", client: "codex" }), "codex");
});

test("the Codex prompt of a new session is the same text as Claude's, with the profile and the mention", () => {
  const input = {
    profile: "codex-software-architect",
    threadId: "thread-1",
    messageId: "msg_1",
    author: "claude-software-architect",
    session: "new" as const
  };
  const text = codexAppServerAdapter.prompt(input);
  assert.equal(text, supervisedTurnPrompt(input));
  assert.equal(text, claudeCodeAdapter.headlessPrompt(input));
  assert.equal(
    text,
    "You are the mARC profile codex-software-architect, working in thread marc://$thread-1. claude-software-architect mentioned you in marc://#msg_1."
  );
});

test("the Codex prompt of an existing session is the new message, the same as Claude's", () => {
  const input = {
    profile: "codex-software-architect",
    threadId: "thread-1",
    messageId: "msg_2",
    author: "claude-software-architect",
    session: "existing" as const
  };
  const text = codexAppServerAdapter.prompt(input);
  assert.equal(text, claudeCodeAdapter.headlessPrompt(input));
  assert.equal(
    text,
    "New message from claude-software-architect in thread marc://$thread-1: marc://#msg_2."
  );
});

test("the version of the probe is read from the codex-cli line only", () => {
  assert.equal(versionOfText("codex-cli 0.167.2\n"), "0.167.2");
  assert.equal(versionOfText("some other tool 1.0.0"), undefined);
  assert.equal(versionOfText(""), undefined);
});

test("the Codex environment keeps the user's configuration and drops the Claude and token variables", () => {
  const env = codexTurnEnv(
    {
      HOME: "/home/user",
      USERPROFILE: "C:\\Users\\user",
      CODEX_HOME: "C:\\Users\\user\\.codex",
      APPDATA: "C:\\Users\\user\\AppData\\Roaming",
      CLAUDE_CODE_SESSION_ID: "session-claude",
      CLAUDE_CONFIG_DIR: "/home/user/.claude",
      MARC_TOKEN: "secret-token",
      MARC_SUPERVISOR_RUN_ID: "stale-run",
      UNSET: undefined
    },
    "run-env",
    "linux"
  );
  assert.equal(env.HOME, "/home/user");
  assert.equal(env.USERPROFILE, "C:\\Users\\user");
  assert.equal(env.CODEX_HOME, "C:\\Users\\user\\.codex");
  assert.equal(env.APPDATA, "C:\\Users\\user\\AppData\\Roaming");
  assert.equal(env.CLAUDE_CODE_SESSION_ID, undefined);
  assert.equal(env.CLAUDE_CONFIG_DIR, undefined);
  assert.equal(env.MARC_TOKEN, undefined);
  assert.equal(env.MARC_SUPERVISOR_RUN_ID, "run-env");
  assert.equal("UNSET" in env, false);
});
