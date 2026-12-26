import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeSupervision } from "../src/core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionFacts,
  SupervisionRecord
} from "../src/core/activation-supervision-types.js";
import { queueListeningOf } from "../src/core/codex-queue-listening.js";
import {
  parseCodexProcessRows,
  type CodexProcessesRead,
  type ProcessRow
} from "../src/core/process-table.js";
import { hostedCardsOf } from "../src/daemon/supervision-hosted-cards.js";
import { hostedStartOf } from "../src/daemon/supervision-hosted-start.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  BOUND,
  CARD,
  DONE,
  NATIVE,
  PROMPT,
  fileWith,
  type DeliverCall
} from "./daemon-supervision-hosted-deliver-fixtures.js";
import {
  BUSY_SLOT,
  CLOSED_SLOT,
  DEPS,
  QUEUE_SLOT,
  deliverQueued,
  factsOf,
  judgmentOf,
  recordWith,
  startOfSlot,
  type QueueCall
} from "./daemon-supervision-queue-fixtures.js";

test("a granted mention on a TUI open without remote starts, is delivered once by the queue, and ends done without the App Server", async () => {
  const verdict = judgeSupervision(factsOf(QUEUE_SLOT));
  assert.deepEqual(verdict, { action: "none", reason: "listening" });
  assert.deepEqual(hostedCardsOf(judgmentOf(undefined, verdict, QUEUE_SLOT)), [
    CARD
  ]);

  const started = hostedStartOf(
    startOfSlot(fileWith([], [BOUND]), QUEUE_SLOT),
    DEPS
  );
  assert.equal(started.value.response.decision, "started");
  const record = (started.file as ThreadFile).supervision?.records[0];
  assert.equal(record?.status, "starting");
  assert.equal(record?.turn?.queue, true);

  const queueCalls: QueueCall[] = [];
  const hostedCalls: DeliverCall[] = [];
  const end = await deliverQueued(
    started.file as ThreadFile,
    queueCalls,
    hostedCalls
  );
  assert.deepEqual(queueCalls, [{ nativeSessionId: NATIVE, text: PROMPT }]);
  assert.deepEqual(hostedCalls, []);
  assert.deepEqual(end, DONE);
});

test("a busy TUI open without remote is not waiting as busy: the mention still goes to the queue once", async () => {
  const verdict = judgeSupervision(factsOf(BUSY_SLOT));
  assert.deepEqual(verdict, { action: "none", reason: "listening" });

  const started = hostedStartOf(
    startOfSlot(fileWith([], [BOUND]), BUSY_SLOT),
    DEPS
  );
  assert.equal(started.value.response.decision, "started");
  const queueCalls: QueueCall[] = [];
  const hostedCalls: DeliverCall[] = [];
  const end = await deliverQueued(
    started.file as ThreadFile,
    queueCalls,
    hostedCalls
  );
  assert.equal(queueCalls.length, 1);
  assert.deepEqual(hostedCalls, []);
  assert.deepEqual(end, DONE);
});

test("a TUI closed by its owner is not a queue listener: the card awaits the approval and the queue is never called", () => {
  const verdict = judgeSupervision(factsOf(CLOSED_SLOT));
  assert.deepEqual(verdict, {
    action: "create",
    status: "awaiting_confirmation",
    reason: undefined
  });
  assert.deepEqual(
    hostedCardsOf(judgmentOf(undefined, verdict, CLOSED_SLOT)),
    []
  );
});

test("a TUI that closes between the judgment and the start is refused as hosted_not_listening, and no card starts", () => {
  const verdict = judgeSupervision(factsOf(QUEUE_SLOT));
  assert.deepEqual(hostedCardsOf(judgmentOf(undefined, verdict, QUEUE_SLOT)), [
    CARD
  ]);

  const started = hostedStartOf(
    startOfSlot(fileWith([], [BOUND]), CLOSED_SLOT),
    DEPS
  );
  assert.equal(started.value.response.decision, "refused");
  const record = (started.file as ThreadFile).supervision?.records[0];
  assert.equal(record?.status, "waiting");
  assert.equal(record?.reason, "hosted_not_listening");
});

test("a slot whose recorded owner is gone, with one live resume of its own session, is delivered once through the queue", async () => {
  const queueListening = queueListeningOf({
    policyEnabled: true,
    sameHost: true,
    client: "codex",
    nativeSessionId: NATIVE,
    nativePending: false,
    owner: { clientPid: 999, clientStartedAt: 1 },
    natives: [{ pid: 400, startedAt: 6000, nativeSessionId: NATIVE }],
    table: undefined,
    turnRunning: false
  });
  assert.equal(queueListening, true);
  const slot = { ...QUEUE_SLOT, queueListening } as SlotFacts;

  const verdict = judgeSupervision(factsOf(slot));
  assert.deepEqual(verdict, { action: "none", reason: "listening" });
  assert.deepEqual(hostedCardsOf(judgmentOf(undefined, verdict, slot)), [CARD]);

  const started = hostedStartOf(startOfSlot(fileWith([], [BOUND]), slot), DEPS);
  assert.equal(started.value.response.decision, "started");
  const queueCalls: QueueCall[] = [];
  const hostedCalls: DeliverCall[] = [];
  const end = await deliverQueued(
    started.file as ThreadFile,
    queueCalls,
    hostedCalls
  );
  assert.deepEqual(queueCalls, [{ nativeSessionId: NATIVE, text: PROMPT }]);
  assert.deepEqual(hostedCalls, []);
  assert.deepEqual(end, DONE);
});

/** One candidate line in the shape the host reader writes: pid, start, image, readable, and the command line in base64. */
const candidateOf = (
  pid: number,
  startedAt: string,
  image: string,
  commandLine: string
): string =>
  [
    pid,
    startedAt,
    image,
    "1",
    Buffer.from(commandLine, "utf8").toString("base64")
  ].join("\t");

/** The command line of the nvm launcher and of its native: the same argv, so the same resume. */
const RESUME_LINE = `"C:\\Users\\dev\\.nodejs\\codex.exe" --no-daemon --enable wake_on_agent_messages resume ${NATIVE}`;

test("an nvm launcher chain of one TUI, with its native resuming the slot's session, is one process: the queue delivers once", async () => {
  const output = [
    candidateOf(100, "6000", "codex.exe", RESUME_LINE),
    candidateOf(102, "6000", "codex.exe", RESUME_LINE)
  ].join("\n");
  const read = parseCodexProcessRows(output) as Extract<
    CodexProcessesRead,
    { status: "available" }
  >;
  const table: ProcessRow[] = [
    { pid: 90, ppid: 1, startedAt: 5900 },
    { pid: 100, ppid: 90, startedAt: 6000 },
    { pid: 101, ppid: 100, startedAt: 6000 },
    { pid: 102, ppid: 101, startedAt: 6000 }
  ];
  assert.equal(read.natives?.length, 2);
  const queueListening = queueListeningOf({
    policyEnabled: true,
    sameHost: true,
    client: "codex",
    nativeSessionId: NATIVE,
    nativePending: false,
    owner: { clientPid: 999, clientStartedAt: 1 },
    natives: read.natives,
    table,
    turnRunning: false
  });
  assert.equal(queueListening, true);
  const slot = { ...QUEUE_SLOT, queueListening } as SlotFacts;

  const verdict = judgeSupervision(factsOf(slot));
  assert.deepEqual(verdict, { action: "none", reason: "listening" });
  assert.deepEqual(hostedCardsOf(judgmentOf(undefined, verdict, slot)), [CARD]);

  const started = hostedStartOf(startOfSlot(fileWith([], [BOUND]), slot), DEPS);
  assert.equal(started.value.response.decision, "started");
  const queueCalls: QueueCall[] = [];
  const hostedCalls: DeliverCall[] = [];
  const end = await deliverQueued(
    started.file as ThreadFile,
    queueCalls,
    hostedCalls
  );
  assert.deepEqual(queueCalls, [{ nativeSessionId: NATIVE, text: PROMPT }]);
  assert.deepEqual(hostedCalls, []);
  assert.deepEqual(end, DONE);
});

test("a mention held by a pause on a TUI open without remote waits with its hold, then is delivered once through the queue when the hold ends", async () => {
  const held: SupervisionFacts["reservation"] = {
    status: "held",
    reason: "workspace_paused"
  };
  const first = judgeSupervision(factsOf(QUEUE_SLOT, held));
  assert.deepEqual(first, {
    action: "create",
    status: "waiting",
    reason: "workspace_paused"
  });

  const waiting: SupervisionRecord = {
    ...recordWith("waiting"),
    reason: "workspace_paused"
  };
  const still = judgeSupervision(factsOf(QUEUE_SLOT, held, waiting));
  assert.deepEqual(still, {
    action: "update",
    status: "waiting",
    reason: "workspace_paused"
  });

  const granted = judgeSupervision(factsOf(QUEUE_SLOT, undefined, waiting));
  assert.deepEqual(granted, { action: "none", reason: "listening" });
  assert.deepEqual(hostedCardsOf(judgmentOf(waiting, granted, QUEUE_SLOT)), [
    CARD
  ]);

  const started = hostedStartOf(
    startOfSlot(fileWith([waiting], [BOUND]), QUEUE_SLOT),
    DEPS
  );
  assert.equal(started.value.response.decision, "started");
  const queueCalls: QueueCall[] = [];
  const hostedCalls: DeliverCall[] = [];
  const end = await deliverQueued(
    started.file as ThreadFile,
    queueCalls,
    hostedCalls
  );
  assert.equal(queueCalls.length, 1);
  assert.deepEqual(hostedCalls, []);
  assert.deepEqual(end, DONE);
});
