import assert from "node:assert/strict";
import { test } from "node:test";
import { startCodexTurn } from "../src/daemon/codex-app-server-turn.js";
import type {
  ApprovalDecision,
  ApprovalSummary,
  CodexDriverEvent
} from "../src/daemon/codex-app-server-types.js";
import {
  cleanupRun,
  COMMAND_METHOD,
  exitedLog,
  FAKE_THREAD_ID,
  FAKE_TURN_ID,
  responseTo,
  spawnFakeAppServer,
  turnRequest
} from "./daemon-codex-app-server-fixtures.js";

const TIMEOUT_MS = 15_000;

test(
  "the summary names the command, its cwd and its turn, and redacts bearer tokens",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("approval-command");
    t.after(cleanupRun(run));
    const asked: ApprovalSummary[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onApproval: (summary) => {
          asked.push(summary);
          return "decline";
        }
      })
    ).result;
    await run.exited;
    assert.equal(result.outcome, "completed");
    assert.deepEqual(asked[0], {
      kind: "command",
      method: COMMAND_METHOD,
      nativeId: 9001,
      threadId: FAKE_THREAD_ID,
      turnId: FAKE_TURN_ID,
      detail: {
        commandPreview: "Write-Output F5_PROBE Bearer [redacted]",
        cwd: "C:/work",
        reason: "escalation requested"
      }
    });
  }
);

test(
  "the summary of a form names fields and types, never their values or defaults",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("approval-elicitation");
    t.after(cleanupRun(run));
    const asked: ApprovalSummary[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onApproval: (summary) => {
          asked.push(summary);
          return "decline";
        }
      })
    ).result;
    await run.exited;
    assert.equal(result.outcome, "completed");
    assert.deepEqual(asked[0]?.detail, {
      serverName: "f5_probe",
      toolName: undefined,
      mode: "form",
      messagePreview: "Confirm the probe?",
      paramsPreview: undefined,
      fields: [{ name: "confirm", type: "boolean", required: false }]
    });
  }
);

test(
  "an approval with no answer by the deadline is declined, and the turn still completes",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("approval-command");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        approvalTimeoutMs: 50,
        onApproval: () => new Promise<ApprovalDecision>(() => undefined)
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.deepEqual(responseTo(log, 9001)?.result, { decision: "decline" });
    assert.deepEqual(result.events, [
      {
        kind: "approval",
        method: COMMAND_METHOD,
        nativeId: 9001,
        decision: "decline",
        reason: "deadline"
      }
    ]);
  }
);

test(
  "an answer that arrives after the deadline is ignored and never reopens the approval",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("approval-command");
    t.after(cleanupRun(run));
    let release: (decision: ApprovalDecision) => void = () => undefined;
    const late = new Promise<ApprovalDecision>((resolve) => {
      release = resolve;
    });
    const seen: CodexDriverEvent[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        approvalTimeoutMs: 50,
        onApproval: () => late,
        onEvent: (event) => {
          seen.push(event);
        }
      })
    ).result;
    release("accept");
    // The exit of the run is the later event: its log holds every answer the fake received.
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.deepEqual(responseTo(log, 9001)?.result, { decision: "decline" });
    assert.deepEqual(seen, [
      {
        kind: "approval",
        method: COMMAND_METHOD,
        nativeId: 9001,
        decision: "decline",
        reason: "deadline"
      },
      { kind: "approval_late_reply_ignored", nativeId: 9001 }
    ]);
  }
);

test(
  "an approval pending when the turn ends is declined with reason turn_ended",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("approval-pending-at-end");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        approvalTimeoutMs: 60_000,
        onApproval: () => new Promise<ApprovalDecision>(() => undefined)
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "interrupted");
    assert.deepEqual(responseTo(log, 9007)?.result, { decision: "decline" });
    assert.deepEqual(result.events, [
      {
        kind: "approval",
        method: COMMAND_METHOD,
        nativeId: 9007,
        decision: "decline",
        reason: "turn_ended"
      }
    ]);
  }
);

test(
  "a callback that throws declines the approval with reason callback_failed",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("approval-command");
    t.after(cleanupRun(run));
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onApproval: () => {
          throw new Error("the store is down");
        }
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.deepEqual(responseTo(log, 9001)?.result, { decision: "decline" });
    assert.deepEqual(result.events, [
      {
        kind: "approval",
        method: COMMAND_METHOD,
        nativeId: 9001,
        decision: "decline",
        reason: "callback_failed"
      }
    ]);
  }
);

test(
  "a server request mARC does not handle is refused as method not found, and reported",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("unhandled-request");
    t.after(cleanupRun(run));
    const asked: ApprovalSummary[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onApproval: (summary) => {
          asked.push(summary);
          return "accept";
        }
      })
    ).result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.equal(asked.length, 0);
    assert.deepEqual(responseTo(log, "perm-1")?.error, {
      code: -32601,
      message: "mARC does not handle this server request"
    });
    assert.deepEqual(result.events, [
      {
        kind: "unhandled_server_request",
        method: "item/permissions/requestApproval",
        nativeId: "perm-1"
      }
    ]);
  }
);

test(
  "the automatic reviewer's decisions arrive as notifications and open no panel request",
  { timeout: TIMEOUT_MS },
  async (t) => {
    const run = spawnFakeAppServer("auto-review");
    t.after(cleanupRun(run));
    const asked: string[] = [];
    const result = await startCodexTurn(
      run.streams,
      turnRequest({
        onApproval: () => {
          asked.push("panel");
          return "decline";
        }
      })
    ).result;
    await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.deepEqual(asked, []);
    assert.equal(
      result.events.some((event) => event.kind === "approval"),
      false
    );
  }
);
