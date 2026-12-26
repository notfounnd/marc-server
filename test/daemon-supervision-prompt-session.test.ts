import assert from "node:assert/strict";
import test from "node:test";
import { codexAppServerAdapter } from "../src/core/codex-adapter.js";
import { claudeCodeAdapter } from "../src/core/client-adapters.js";
import { CONTINUE_PROMPT } from "../src/core/turn-prompt.js";
import {
  hostedPromptInputOf,
  promptOf,
  sessionOf,
  turnPromptOf
} from "../src/daemon/supervision-turn-helpers.js";
import type { LaunchPlan } from "../src/daemon/supervision-turn-steps.js";

const NEW_WITH_MENTION =
  "You are the mARC profile claude-software-architect, working in thread marc://$thread-1. claude-dev mentioned you in marc://#msg_2.";
const EXISTING =
  "New message from claude-dev in thread marc://$thread-1: marc://#msg_2.";
const FORBIDDEN_TERMS = [
  "workspace_bootstrap",
  "marc wait",
  "deadline",
  "workspace_audit",
  "recommendations"
];

/** The fields a launch plan contributes to its prompt: the mode, the continuation and the facts of the mention. */
function planOf(mode: "new" | "resume", continuation = false): LaunchPlan {
  return {
    mode,
    continuation,
    threadId: "thread-1",
    recipient: "claude-software-architect",
    messageId: "msg_2",
    author: "claude-dev"
  } as unknown as LaunchPlan;
}

test("the mode of a turn selects its session: a new turn creates it, a resumed turn enters the existing one", () => {
  assert.equal(sessionOf("new"), "new");
  assert.equal(sessionOf("resume"), "existing");
});

test("a new turn sends the new-session text with the mention", () => {
  assert.equal(promptOf(planOf("new"), claudeCodeAdapter), NEW_WITH_MENTION);
});

test("a resumed turn sends only the new message", () => {
  assert.equal(promptOf(planOf("resume"), claudeCodeAdapter), EXISTING);
});

test("a hosted delivery always selects the existing session, whatever the turn mode", () => {
  const input = hostedPromptInputOf({
    threadId: "thread-1",
    recipient: "claude-software-architect",
    messageId: "msg_2",
    author: "claude-dev",
    continuation: false
  });
  assert.equal(input.session, "existing");
  assert.equal(claudeCodeAdapter.headlessPrompt(input), EXISTING);
});

test("a continuation of a resumed session sends the continue prompt, unchanged", () => {
  assert.equal(
    promptOf(planOf("resume", true), claudeCodeAdapter),
    CONTINUE_PROMPT
  );
});

test("a continuation of a new session sends the new-session text, never the continue prompt", () => {
  assert.equal(
    promptOf(planOf("new", true), claudeCodeAdapter),
    NEW_WITH_MENTION
  );
});

test("the headless runner and the App Server executor send the same text for every turn shape", () => {
  for (const mode of ["new", "resume"] as const) {
    for (const continuation of [false, true]) {
      const plan = planOf(mode, continuation);
      assert.equal(
        turnPromptOf(plan, codexAppServerAdapter),
        promptOf(plan, claudeCodeAdapter),
        `${mode} continuation=${continuation}`
      );
    }
  }
});

test("no supervised text names a bootstrap, a wait, a deadline, an audit or the recommendations", () => {
  for (const text of [NEW_WITH_MENTION, EXISTING, CONTINUE_PROMPT]) {
    for (const term of FORBIDDEN_TERMS) {
      assert.equal(text.includes(term), false, `${term} in: ${text}`);
    }
  }
});
