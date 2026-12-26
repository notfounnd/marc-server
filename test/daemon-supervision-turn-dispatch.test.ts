import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import {
  dispatchTurn,
  turnKindOf,
  type TurnKind
} from "../src/daemon/supervision-turn-dispatch.js";

const BASE: SupervisionRecord = {
  messageId: "message-1",
  messageAt: "2026-11-17T10:00:00.000Z",
  recipient: "codex-architect",
  stage: "planning",
  status: "starting",
  createdAt: "2026-11-17T12:00:00.000Z",
  expiresAt: "2026-11-17T13:00:00.000Z",
  attempt: 1,
  runId: "run-1"
};

const PROCESS_TURN = {
  generation: 1,
  mode: "resume",
  fingerprint: "fingerprint-1",
  continuation: false
} as const;

type Case = { name: string; record: SupervisionRecord; kind: TurnKind };

const CASES: Case[] = [
  {
    name: "a hosted turn",
    record: { ...BASE, turn: { ...PROCESS_TURN, hosted: true } },
    kind: "hosted"
  },
  {
    name: "a process turn",
    record: { ...BASE, turn: PROCESS_TURN },
    kind: "process"
  },
  { name: "a card with no turn yet", record: BASE, kind: "process" }
];

for (const scenario of CASES) {
  test(`turnKindOf reads ${scenario.name} as ${scenario.kind}`, () => {
    assert.equal(turnKindOf(scenario.record), scenario.kind);
  });

  test(`dispatchTurn sends ${scenario.name} to its ${scenario.kind} route only`, async () => {
    const sent: TurnKind[] = [];
    const routes: Record<
      TurnKind,
      (call: { record: SupervisionRecord }) => Promise<void>
    > = {
      hosted: async () => {
        sent.push("hosted");
      },
      process: async () => {
        sent.push("process");
      }
    };
    await dispatchTurn(routes, { record: scenario.record });
    assert.deepEqual(sent, [scenario.kind]);
  });
}
