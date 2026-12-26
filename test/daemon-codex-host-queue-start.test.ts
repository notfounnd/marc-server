import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openLink, type HostLink } from "../src/daemon/codex-host-link.js";
import {
  PRODUCTION_HOST_PORTS,
  type CodexHostLaunch
} from "../src/daemon/codex-host-process.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import { fakeLaunchOf, readHostLog } from "./codex-host-real-process.js";
import {
  endpointOf,
  socketKeyOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import { waitUntil } from "./wait-until.js";

after(cleanDirs);

const LIMITS = { timeoutMs: 20_000, intervalMs: 25 };

/** A line of the fake host's log that records a turn started, with the text it carried. */
type TurnLine = { method: string; threadId: string; text: string };

/** A line of the fake host's log for a start request on a queued entry. */
type StartLine = {
  method: string;
  threadId: string;
  queuedSubmissionId: string;
};

type Hosted = {
  dataDir: string;
  root: string;
  services: CodexHostServices;
  threadId: string;
  key: string;
  tui: HostLink;
};

function servicesOf(dataDir: string): CodexHostServices {
  return createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir),
    graceMs: 60_000,
    sweepMs: 60_000
  });
}

async function launchOf(
  dataDir: string,
  root: string
): Promise<CodexHostLaunch> {
  const answer = await fakeLaunchOf(dataDir).resolve(root);
  return (answer as { launch: CodexHostLaunch }).launch;
}

/** A hosted thread, and a terminal client on the same host, as a person typing into the TUI would be. */
async function hostedThread(): Promise<Hosted> {
  const dataDir = dirOf();
  const root = dirOf();
  const services = servicesOf(dataDir);
  const opened = await services.open(root, {
    kind: "start",
    threadId: "queue-start-thread",
    model: "fake-model",
    reasoningEffort: "low"
  });
  const threadId = (opened as { nativeSessionId: string }).nativeSessionId;
  const endpoint = endpointOf(
    testSocketBase(dataDir),
    socketKeyOf(dataDir, root, process.platform)
  );
  const tui = (await openLink(
    PRODUCTION_HOST_PORTS,
    await launchOf(dataDir, root),
    endpoint,
    { onNotification: () => undefined }
  )) as HostLink;
  return {
    dataDir,
    root,
    services,
    threadId,
    key: workspaceKeyOf(root, process.platform),
    tui
  };
}

async function closeHosted(hosted: Hosted): Promise<void> {
  await hosted.tui.close();
  await hosted.services.hosts.shutdown();
}

/** Starts a turn on the terminal with the text, and returns its turn id. */
async function turnFrom(hosted: Hosted, text: string): Promise<string> {
  const started = await hosted.tui.client.request("turn/start", {
    threadId: hosted.threadId,
    input: [{ type: "text", text, text_elements: [] }]
  });
  return (started as { turn: { id: string } }).turn.id;
}

async function untilBusy(hosted: Hosted): Promise<void> {
  await waitUntil(
    () => hosted.services.usage.useOf(hosted.key).activeTurns === 1,
    { ...LIMITS, describe: () => "The held turn" }
  );
}

/** Interrupts a turn from the terminal, and waits until the controller has seen it end. */
async function interrupt(hosted: Hosted, turnId: string): Promise<void> {
  await hosted.tui.client.request("turn/interrupt", {
    threadId: hosted.threadId,
    turnId
  });
  await waitUntil(
    () => hosted.services.usage.useOf(hosted.key).activeTurns === 0,
    { ...LIMITS, describe: () => "The interrupted turn's end" }
  );
}

async function untilCompleted(hosted: Hosted, runId: string): Promise<void> {
  await waitUntil(
    () => hosted.services.deliveryState(hosted.root, runId) === "completed",
    { ...LIMITS, describe: () => `The delivery ${runId}` }
  );
}

/** The turns the fake host started on the thread, in order. */
function turnLinesOf(hosted: Hosted): TurnLine[] {
  const lines = readHostLog(hosted.dataDir) as unknown as TurnLine[];
  return lines
    .filter((line) => line.method === "fake/turnStarted")
    .filter((line) => line.threadId === hosted.threadId);
}

function turnTextsOf(hosted: Hosted): string[] {
  return turnLinesOf(hosted).map((line) => line.text);
}

/** The start requests the host received on the thread, in order. */
function startLinesOf(hosted: Hosted): StartLine[] {
  const lines = readHostLog(hosted.dataDir) as unknown as StartLine[];
  return lines
    .filter((line) => line.method === "thread/queue/start")
    .filter((line) => line.threadId === hosted.threadId);
}

async function untilStartLines(hosted: Hosted, count: number): Promise<void> {
  await waitUntil(() => startLinesOf(hosted).length === count, {
    ...LIMITS,
    describe: () => `The ${count} start request(s) on the thread`
  });
}

test(
  "idle after an interrupted turn: the delivery's turn starts and completes",
  { timeout: 240_000 },
  async () => {
    const hosted = await hostedThread();
    const held = await turnFrom(hosted, "HOLD");
    await untilBusy(hosted);
    await interrupt(hosted, held);

    const answer = await hosted.services.deliver(
      hosted.root,
      hosted.threadId,
      "after",
      "run-after-interrupt"
    );
    assert.equal(answer.status, "accepted");
    await untilCompleted(hosted, "run-after-interrupt");
    assert.deepEqual(turnTextsOf(hosted), ["HOLD", "after"]);
    await closeHosted(hosted);
  }
);

test(
  "busy, then the turn is interrupted: the queued delivery starts after the interrupt",
  { timeout: 240_000 },
  async () => {
    const hosted = await hostedThread();
    const held = await turnFrom(hosted, "HOLD");
    await untilBusy(hosted);

    const answer = await hosted.services.deliver(
      hosted.root,
      hosted.threadId,
      "next",
      "run-busy-interrupted"
    );
    assert.equal(answer.status, "accepted");
    assert.equal(
      hosted.services.deliveryState(hosted.root, "run-busy-interrupted"),
      "accepted"
    );

    await interrupt(hosted, held);
    await untilCompleted(hosted, "run-busy-interrupted");
    assert.deepEqual(turnTextsOf(hosted), ["HOLD", "next"]);
    await closeHosted(hosted);
  }
);

test(
  "idle after a normal turn: the delivery runs in exactly one turn",
  { timeout: 240_000 },
  async () => {
    const hosted = await hostedThread();
    await turnFrom(hosted, "first");

    const answer = await hosted.services.deliver(
      hosted.root,
      hosted.threadId,
      "second",
      "run-after-normal"
    );
    assert.equal(answer.status, "accepted");
    await untilCompleted(hosted, "run-after-normal");
    assert.deepEqual(turnTextsOf(hosted), ["first", "second"]);
    // The start after the queue add can only be refused, so at most one request reaches the host for this delivery.
    assert.ok(startLinesOf(hosted).length <= 1);
    await closeHosted(hosted);
  }
);

test(
  "busy, then the turn completes normally: exactly one turn for the delivery, and its refused start changes nothing",
  { timeout: 240_000 },
  async () => {
    const hosted = await hostedThread();
    const held = await turnFrom(hosted, "HOLD");
    await untilBusy(hosted);

    const answer = await hosted.services.deliver(
      hosted.root,
      hosted.threadId,
      "next",
      "run-busy-normal"
    );
    assert.equal(answer.status, "accepted");
    await hosted.tui.client.request("fake/finishTurn", { turnId: held });
    await untilCompleted(hosted, "run-busy-normal");
    await untilStartLines(hosted, 2);
    assert.deepEqual(turnTextsOf(hosted), ["HOLD", "next"]);
    // The start after the queue add is refused while the held turn runs (busy). The one after the held turn ends finds
    // the entry already drained (not found). Both are benign, so neither starts a second turn.
    await closeHosted(hosted);
  }
);

test(
  "a queued entry that is not mARC's stays held after an interrupt, and mARC starts only its own",
  { timeout: 240_000 },
  async () => {
    const hosted = await hostedThread();
    const held = await turnFrom(hosted, "HOLD");
    await untilBusy(hosted);
    // Queued first, so a start in arrival order would pick it before mARC's entry.
    const other = await hosted.tui.client.request("thread/queue/add", {
      threadId: hosted.threadId,
      input: [{ type: "text", text: "other", text_elements: [] }],
      clientUserMessageId: "terminal-entry"
    });
    const otherId = (other as { queuedSubmission: { id: string } })
      .queuedSubmission.id;
    assert.equal(typeof otherId, "string");
    await interrupt(hosted, held);

    const answer = await hosted.services.deliver(
      hosted.root,
      hosted.threadId,
      "mention HOLD",
      "run-own-entry"
    );
    assert.equal(answer.status, "accepted");
    await waitUntil(
      () =>
        hosted.services.deliveryState(hosted.root, "run-own-entry") ===
        "started",
      { ...LIMITS, describe: () => "The mARC entry's turn" }
    );
    assert.deepEqual(turnTextsOf(hosted), ["HOLD", "mention HOLD"]);
    await untilStartLines(hosted, 1);
    assert.ok(
      startLinesOf(hosted).every((line) => line.queuedSubmissionId !== otherId)
    );
    await closeHosted(hosted);
  }
);
