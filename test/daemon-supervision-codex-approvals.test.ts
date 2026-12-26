import assert from "node:assert/strict";
import test from "node:test";
import { runAppServerTurn } from "../src/daemon/codex-turn-executor.js";
import { readLog } from "./daemon-codex-app-server-fixtures.js";
import {
  cardOf,
  harnessOf,
  openRequestsOf,
  RUN_ID,
  THREAD_ID,
  WORKSPACE_ID,
  type Harness
} from "./daemon-supervision-codex-harness.js";

/** A test that waits for the panel must fail, not hang, if the request never opens. */
const TIMEOUT_MS = 30_000;

/** The panel's decision on one request, as the daemon's decide route makes it. */
function decideIn(
  harness: Harness,
  requestId: string,
  decision: "allow" | "deny"
) {
  return harness.permissions.decide({
    workspaceId: WORKSPACE_ID,
    threadId: THREAD_ID,
    requestId,
    decision
  });
}

/** The answer the App Server received for one of its server requests. */
function answerTo(harness: Harness, nativeId: number) {
  const log = readLog(harness.run.logFile);
  return log.find((message) => message.id === nativeId)?.result;
}

test(
  "a command approval shows in the panel with its command and cwd, and allow answers accept",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const harness = harnessOf(t, { scenario: "approval-command" });
    const turn = runAppServerTurn(harness.context);
    const [request] = await openRequestsOf(harness, 1);
    assert.equal(request.toolName, "command");
    assert.equal(
      request.summary,
      "Write-Output F5_PROBE Bearer [redacted] (cwd: C:/work)"
    );
    decideIn(harness, request.requestId, "allow");
    await turn;
    assert.deepEqual(answerTo(harness, 9001), { decision: "accept" });
    assert.equal(cardOf(harness.state)?.status, "done");
    assert.equal(cardOf(harness.state)?.outcome?.denials, 0);
  }
);

test(
  "the message_post approval shows its server, tool and redacted parameters, and allow answers accept with empty content",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const harness = harnessOf(t, { scenario: "approval-message-post" });
    const turn = runAppServerTurn(harness.context);
    const [request] = await openRequestsOf(harness, 1);
    assert.equal(request.toolName, "message_post");
    assert.equal(
      request.summary,
      "mcp-marc · message_post: content: hello F5 · api_key=[redacted] · Authorization: [redacted] [redacted]"
    );
    assert.equal(request.summary.includes("sk-f5-secret"), false);
    assert.equal(request.summary.includes("f5-token"), false);
    assert.equal(request.summary.includes("RAW_ONLY_MARKER"), false);
    decideIn(harness, request.requestId, "allow");
    await turn;
    assert.deepEqual(answerTo(harness, 9101), {
      action: "accept",
      content: {}
    });
    assert.equal(cardOf(harness.state)?.status, "done");
  }
);

test(
  "without an answer by the deadline the gate declines, the request closes as denied by timeout, and a later allow conflicts",
  { timeout: TIMEOUT_MS },
  async (t) => {
    // Long enough that the request opens before the deadline even on a loaded machine, and short enough to be quick.
    const deadlineMs = Date.now() + 5_000;
    const harness = harnessOf(t, {
      scenario: "approval-command",
      deadlineMs
    });
    const turn = runAppServerTurn(harness.context);
    const [request] = await openRequestsOf(harness, 1);
    assert.equal(Date.parse(request.expiresAt), deadlineMs);
    await turn;
    assert.deepEqual(answerTo(harness, 9001), { decision: "decline" });
    assert.deepEqual(harness.permissions.query(RUN_ID, request.requestId), {
      status: "deny",
      message: "timeout"
    });
    assert.equal(harness.permissions.openFor(RUN_ID).length, 0);
    assert.deepEqual(decideIn(harness, request.requestId, "allow"), {
      outcome: "conflict",
      status: "deny"
    });
  }
);

test(
  "a turn that ends with an approval open closes it before the card does, and a later allow conflicts",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const harness = harnessOf(t, { scenario: "approval-open-then-complete" });
    const statusAtClose: Array<string | undefined> = [];
    const denyRequest = harness.permissions.denyRequest;
    harness.permissions.denyRequest = (runId, requestId, message) => {
      statusAtClose.push(cardOf(harness.state)?.status);
      denyRequest(runId, requestId, message);
    };
    const turn = runAppServerTurn(harness.context);
    const [request] = await openRequestsOf(harness, 1);
    await turn;
    assert.deepEqual(statusAtClose, ["running"]);
    assert.equal(cardOf(harness.state)?.status, "done");
    assert.deepEqual(answerTo(harness, 9301), { decision: "decline" });
    assert.deepEqual(harness.permissions.query(RUN_ID, request.requestId), {
      status: "deny",
      message: "not a supervised turn"
    });
    assert.deepEqual(decideIn(harness, request.requestId, "allow"), {
      outcome: "conflict",
      status: "deny"
    });
  }
);

test(
  "two approvals of one turn are correlated: each answer reaches the request it answers",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const harness = harnessOf(t, { scenario: "approval-two-requests" });
    const turn = runAppServerTurn(harness.context);
    const [command, file] = await openRequestsOf(harness, 2);
    assert.equal(command.toolName, "command");
    assert.equal(file.toolName, "file change");
    assert.equal(file.summary, "write outside the workspace");
    decideIn(harness, command.requestId, "allow");
    decideIn(harness, file.requestId, "deny");
    await turn;
    assert.deepEqual(answerTo(harness, 9201), { decision: "accept" });
    assert.deepEqual(answerTo(harness, 9202), { decision: "decline" });
    assert.equal(cardOf(harness.state)?.outcome?.denials, 1);
  }
);
