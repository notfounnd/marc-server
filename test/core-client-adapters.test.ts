import assert from "node:assert/strict";
import test from "node:test";
import {
  claudeCodeAdapter,
  claudeHeadlessArgs,
  type HeadlessLaunchInput
} from "../src/core/client-adapters.js";

const SESSION = "5f0c2a6e-8d1b-4c3a-9e7f-2b6d4a1c0e88";
const CONTINUE =
  "you were stopped by the time limit; check what was left half done and continue";

const launchInput: HeadlessLaunchInput = {
  mode: "new",
  sessionId: SESSION,
  prompt: "PROMPT",
  model: "claude-haiku-5-5",
  workspaceRoot: "C:/workspace",
  toolShell: "default",
  baseEnv: {
    PATH: "/usr/bin",
    CLAUDECODE: "1",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    MARC_TOKEN: "fixture-token"
  },
  platform: "linux"
};

const FIXED_ARGS = [
  "PROMPT",
  "-p",
  "--output-format",
  "json",
  "--model",
  "claude-haiku-5-5",
  "--permission-mode",
  "auto"
];

const argvRows: {
  name: string;
  input: HeadlessLaunchInput;
  args: string[];
}[] = [
  {
    name: "a new session passes --session-id after the fixed flags",
    input: launchInput,
    args: [...FIXED_ARGS, "--session-id", SESSION]
  },
  {
    name: "a resumed session passes --resume after the fixed flags",
    input: { ...launchInput, mode: "resume" },
    args: [...FIXED_ARGS, "--resume", SESSION]
  },
  {
    name: "extra flags with several values go last, after the session id",
    input: {
      ...launchInput,
      extraArgs: [
        "--permission-prompt-tool",
        "mcp__mcp-marc__permission_prompt"
      ]
    },
    args: [
      ...FIXED_ARGS,
      "--session-id",
      SESSION,
      "--permission-prompt-tool",
      "mcp__mcp-marc__permission_prompt"
    ]
  }
];

for (const row of argvRows) {
  test(`headless argv: ${row.name}`, () => {
    assert.deepStrictEqual(claudeHeadlessArgs(row.input), row.args);
    assert.deepStrictEqual(
      claudeCodeAdapter.headlessLaunch(row.input).args,
      row.args
    );
  });
}

test("headless launch runs the claude executable in the workspace, without a shell", () => {
  const launch = claudeCodeAdapter.headlessLaunch(launchInput);
  assert.equal(launch.command, "claude");
  assert.equal(launch.cwd, "C:/workspace");
  assert.equal("shell" in launch, false);
});

const envRows: {
  name: string;
  toolShell: HeadlessLaunchInput["toolShell"];
  expectedNames: string[];
}[] = [
  {
    name: "the default tool shell strips every CLAUDE* name and the daemon token",
    toolShell: "default",
    expectedNames: ["PATH"]
  },
  {
    name: "the bash tool shell adds its switch after the strip",
    toolShell: "bash",
    expectedNames: ["CLAUDE_CODE_USE_POWERSHELL_TOOL", "PATH"]
  }
];

for (const row of envRows) {
  test(`headless env: ${row.name}`, () => {
    const launch = claudeCodeAdapter.headlessLaunch({
      ...launchInput,
      toolShell: row.toolShell
    });
    assert.deepStrictEqual(Object.keys(launch.env).sort(), row.expectedNames);
    assert.equal("MARC_TOKEN" in launch.env, false);
  });
}

const promptBase = {
  profile: "reviewer",
  threadId: "thread-x",
  messageId: "msg_1",
  author: "architect",
  session: "new" as const
};

/** The supervised texts carry facts only: no bootstrap order, no wait, no deadline, no audit and no recommendations. */
const FORBIDDEN_TERMS = [
  "workspace_bootstrap",
  "marc wait",
  "deadline",
  "workspace_audit",
  "recommendations"
];

test("the new-session prompt names the profile, the thread and the mention", () => {
  assert.equal(
    claudeCodeAdapter.headlessPrompt(promptBase),
    "You are the mARC profile reviewer, working in thread marc://$thread-x. architect mentioned you in marc://#msg_1."
  );
});

test("the existing-session prompt is only the new message", () => {
  assert.equal(
    claudeCodeAdapter.headlessPrompt({ ...promptBase, session: "existing" }),
    "New message from architect in thread marc://$thread-x: marc://#msg_1."
  );
});

test("the continue prompt is the time-limit text, sent as written", () => {
  assert.equal(claudeCodeAdapter.continuePrompt(), CONTINUE);
});

test("no supervised prompt names a bootstrap, a wait, a deadline, an audit or the recommendations", () => {
  const texts = [
    claudeCodeAdapter.headlessPrompt(promptBase),
    claudeCodeAdapter.headlessPrompt({ ...promptBase, session: "existing" }),
    claudeCodeAdapter.continuePrompt()
  ];
  for (const text of texts) {
    for (const term of FORBIDDEN_TERMS) {
      assert.equal(text.includes(term), false, `${term} in: ${text}`);
    }
  }
});
