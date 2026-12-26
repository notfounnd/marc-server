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
  ELICITATION_METHOD,
  exitedLog,
  FILE_METHOD,
  responseTo,
  spawnFakeAppServer,
  turnRequest
} from "./daemon-codex-app-server-fixtures.js";

const TIMEOUT_MS = 15_000;

interface ApprovalRow {
  name: string;
  scenario: string;
  requestId: number;
  answer: ApprovalDecision;
  expectedReply: Record<string, unknown>;
  expectedAsks: number;
  expectedEvent: CodexDriverEvent;
}

/** Each row is one approval method and one answer, with the reply the App Server must receive. */
const APPROVAL_ROWS: readonly ApprovalRow[] = [
  {
    name: "command accepted by the human is answered accept",
    scenario: "approval-command",
    requestId: 9001,
    answer: "accept",
    expectedReply: { decision: "accept" },
    expectedAsks: 1,
    expectedEvent: {
      kind: "approval",
      method: COMMAND_METHOD,
      nativeId: 9001,
      decision: "accept",
      reason: "answered"
    }
  },
  {
    name: "command declined by the human is answered decline",
    scenario: "approval-command",
    requestId: 9001,
    answer: "decline",
    expectedReply: { decision: "decline" },
    expectedAsks: 1,
    expectedEvent: {
      kind: "approval",
      method: COMMAND_METHOD,
      nativeId: 9001,
      decision: "decline",
      reason: "answered"
    }
  },
  {
    name: "file change accepted by the human is answered accept",
    scenario: "approval-file",
    requestId: 9003,
    answer: "accept",
    expectedReply: { decision: "accept" },
    expectedAsks: 1,
    expectedEvent: {
      kind: "approval",
      method: FILE_METHOD,
      nativeId: 9003,
      decision: "accept",
      reason: "answered"
    }
  },
  {
    name: "file change declined by the human is answered decline",
    scenario: "approval-file",
    requestId: 9003,
    answer: "decline",
    expectedReply: { decision: "decline" },
    expectedAsks: 1,
    expectedEvent: {
      kind: "approval",
      method: FILE_METHOD,
      nativeId: 9003,
      decision: "decline",
      reason: "answered"
    }
  },
  {
    name: "a form without required fields, accepted, is answered with empty content",
    scenario: "approval-elicitation",
    requestId: 9004,
    answer: "accept",
    expectedReply: { action: "accept", content: {} },
    expectedAsks: 1,
    expectedEvent: {
      kind: "approval",
      method: ELICITATION_METHOD,
      nativeId: 9004,
      decision: "accept",
      reason: "answered"
    }
  },
  {
    name: "a form without required fields, declined, is answered decline with null content",
    scenario: "approval-elicitation",
    requestId: 9004,
    answer: "decline",
    expectedReply: { action: "decline", content: null },
    expectedAsks: 1,
    expectedEvent: {
      kind: "approval",
      method: ELICITATION_METHOD,
      nativeId: 9004,
      decision: "decline",
      reason: "answered"
    }
  },
  {
    name: "a command that does not offer accept is declined without asking the human",
    scenario: "approval-command-no-accept",
    requestId: 9002,
    answer: "accept",
    expectedReply: { decision: "decline" },
    expectedAsks: 0,
    expectedEvent: {
      kind: "approval",
      method: COMMAND_METHOD,
      nativeId: 9002,
      decision: "decline",
      reason: "accept_not_offered"
    }
  },
  {
    name: "a form with required fields is declined without asking the human",
    scenario: "approval-elicitation-required",
    requestId: 9005,
    answer: "accept",
    expectedReply: { action: "decline", content: null },
    expectedAsks: 0,
    expectedEvent: {
      kind: "approval",
      method: ELICITATION_METHOD,
      nativeId: 9005,
      decision: "decline",
      reason: "elicitation_input_required"
    }
  },
  {
    name: "a url elicitation is declined without asking the human",
    scenario: "approval-elicitation-url",
    requestId: 9006,
    answer: "accept",
    expectedReply: { action: "decline", content: null },
    expectedAsks: 0,
    expectedEvent: {
      kind: "approval",
      method: ELICITATION_METHOD,
      nativeId: 9006,
      decision: "decline",
      reason: "elicitation_mode_unsupported"
    }
  }
];

for (const row of APPROVAL_ROWS) {
  test(`approval contract: ${row.name}`, { timeout: TIMEOUT_MS }, async (t) => {
    const run = spawnFakeAppServer(row.scenario);
    t.after(cleanupRun(run));
    const asked: ApprovalSummary[] = [];
    const handle = startCodexTurn(
      run.streams,
      turnRequest({
        onApproval: (summary) => {
          asked.push(summary);
          return row.answer;
        }
      })
    );
    const result = await handle.result;
    const log = await exitedLog(run);
    assert.equal(result.outcome, "completed");
    assert.deepEqual(responseTo(log, row.requestId)?.result, row.expectedReply);
    assert.equal(asked.length, row.expectedAsks);
    assert.deepEqual(result.events, [row.expectedEvent]);
  });
}
