import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  SupervisionRecord,
  SupervisionTurn
} from "../src/core/activation-supervision-types.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { slotOf } from "../src/daemon/supervision-facts.js";
import {
  endedUncertainHosted,
  isUncertainHosted
} from "../src/daemon/supervision-hosted-reconcile.js";
import {
  decideCard,
  type Context,
  type OpenCard
} from "../src/daemon/supervision-reconcile-cards.js";
import type { SupervisionRunner } from "../src/daemon/supervision-runner.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

const WORKSPACE = { rootPath: "C:\\Projetos\\fixture" } as WorkspaceInfo;
const THREAD_ID = "thread-1";
const RECIPIENT = "codex-architect";
const RUN_ID = "run-1";
const NOW_MS = Date.parse("2026-11-17T12:00:00.000Z");
const SLOT = slotOf(WORKSPACE, THREAD_ID, RECIPIENT);

const BINDING = {
  client: "codex",
  nativeSessionId: "session-1",
  owner: { clientPid: 4321, clientStartedAt: 1 }
} as unknown as SessionBinding;

const HOSTED_TURN = {
  mode: "resume",
  generation: 0,
  fingerprint: "fingerprint-1",
  continuation: false,
  hosted: true
} as unknown as SupervisionTurn;

const PROCESS_TURN = {
  mode: "resume",
  generation: 0,
  fingerprint: "fingerprint-1",
  continuation: false
} as unknown as SupervisionTurn;

function startingCard(turn: SupervisionTurn): SupervisionRecord {
  return {
    messageId: "message-1",
    recipient: RECIPIENT,
    stage: "execution",
    status: "starting",
    runId: RUN_ID,
    attempt: 1,
    expiresAt: "2026-11-17T13:00:00.000Z",
    permissions: [],
    canRetry: false,
    canContinue: false,
    turn
  } as unknown as SupervisionRecord;
}

function fileWith(card: SupervisionRecord): ThreadFile {
  return {
    slots: { [slotKey(SLOT)]: BINDING },
    supervision: { records: [card], floors: {} }
  } as unknown as ThreadFile;
}

/** A runner that only answers whether the run is live: any delivery call would fail, so none is made. */
function runnerWith(live: boolean): SupervisionRunner {
  return { isLive: () => live } as unknown as SupervisionRunner;
}

function contextWith(live: boolean): Context {
  return {
    deps: { runner: runnerWith(live), options: { now: () => NOW_MS } },
    target: { workspace: WORKSPACE, threadId: THREAD_ID },
    agents: { status: "unavailable" },
    table: { status: "unavailable" }
  } as unknown as Context;
}

test("a hosted starting card whose run is not live is uncertain", () => {
  const card = startingCard(HOSTED_TURN);
  assert.equal(isUncertainHosted(runnerWith(false), card as OpenCard), true);
});

test("a hosted starting card whose run is live is left alone", () => {
  const card = startingCard(HOSTED_TURN);
  assert.equal(isUncertainHosted(runnerWith(true), card as OpenCard), false);
});

test("a process starting card is never an uncertain hosted card", () => {
  const card = startingCard(PROCESS_TURN);
  assert.equal(isUncertainHosted(runnerWith(false), card as OpenCard), false);
});

test("endedUncertainHosted fails the card as delivery_uncertain and keeps the binding", () => {
  const card = startingCard(HOSTED_TURN);
  const file = fileWith(card);
  const next = endedUncertainHosted(file, card);
  assert.ok(next);
  const record = next.supervision?.records[0];
  assert.equal(record?.status, "failed");
  assert.equal(record?.reason, "delivery_uncertain");
  assert.equal(next.slots[slotKey(SLOT)], BINDING);
});

test("decideCard ends an uncertain hosted card without sending or releasing its binding", async () => {
  const card = startingCard(HOSTED_TURN);
  const file = fileWith(card);
  const step = await decideCard(contextWith(false), file, card as OpenCard);
  assert.equal(step.undecided, undefined);
  assert.ok(step.file);
  const record = step.file.supervision?.records[0];
  assert.equal(record?.status, "failed");
  assert.equal(record?.reason, "delivery_uncertain");
  assert.equal(step.file.slots[slotKey(SLOT)], BINDING);
});
