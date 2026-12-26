import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { slotKey } from "../src/core/session-slots.js";
import { send } from "./daemon-session-http-fixtures.js";
import {
  renderActivitySection,
  type ActivityRecord,
  type ThreadActivitySnapshot
} from "../src/core/thread-activity-markdown.js";
import {
  endpointOf,
  socketKeyOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import { openLink, type HostLink } from "../src/daemon/codex-host-link.js";
import {
  PRODUCTION_HOST_PORTS,
  type CodexHostLaunch
} from "../src/daemon/codex-host-process.js";
import { supervisionCountsOf } from "../src/daemon/supervision-views.js";
import {
  countOf,
  fakeLaunchOf,
  readHostLog,
  waitUntil
} from "./codex-host-real-process.js";
import {
  CODEX,
  editState,
  hostedRecordsOf,
  hostedThread,
  mentionOf,
  NATIVE_SESSION,
  passSettled,
  pauseWorkspace,
  planningCyclesOf,
  recordsOf,
  savePolicy,
  startHosted,
  stateOf,
  TIMEOUT,
  type HostedThread
} from "./daemon-supervision-hosted-fixtures.js";

const ADD = "thread/queue/add";

/** The number of reservations the pass granted for one message, read from the thread state. */
async function grantedFor(
  thread: HostedThread,
  messageId: string
): Promise<number> {
  const file = await stateOf(thread);
  return (file.reservations ?? []).filter(
    (item) => item.messageId === messageId && item.status === "granted"
  ).length;
}

/** Waits until the hosted delivery of the thread is recorded as done. */
function doneHosted(thread: HostedThread): Promise<boolean> {
  return waitUntil(async () =>
    (await hostedRecordsOf(thread)).some((record) => record.status === "done")
  );
}

/** Opens a terminal on the thread's host, the way a person types into the TUI. */
async function openTerminal(thread: HostedThread): Promise<HostLink> {
  const answer = await fakeLaunchOf(thread.daemon.dataDir).resolve(thread.root);
  const launch = (answer as { launch: CodexHostLaunch }).launch;
  const endpoint = endpointOf(
    testSocketBase(thread.daemon.dataDir),
    socketKeyOf(thread.daemon.dataDir, thread.root, process.platform)
  );
  return (await openLink(PRODUCTION_HOST_PORTS, launch, endpoint, {
    onNotification: () => undefined
  })) as HostLink;
}

test(
  "an idle hosted session gets the mention through the queue: one add, one reservation, one cycle, done, no card",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    const cycles = await planningCyclesOf(thread);
    const message = await mentionOf(thread);
    assert.equal(await doneHosted(thread), true);

    const log = readHostLog(thread.daemon.dataDir);
    assert.equal(countOf(log, ADD, NATIVE_SESSION), 1);
    assert.equal(await grantedFor(thread, message.id), 1);
    assert.equal(await planningCyclesOf(thread), cycles + 1);

    const records = await recordsOf(thread);
    assert.deepEqual(
      records.map((record) => record.status),
      ["done"]
    );
    assert.equal(records[0]?.turn?.hosted, true);

    const file = await stateOf(thread);
    const counts = supervisionCountsOf(
      file.supervision as unknown as Parameters<typeof supervisionCountsOf>[0]
    );
    assert.equal(counts.hostedDeliveries, 1);
    const snapshot = {
      threadId: thread.threadId,
      profiles: [],
      stages: [],
      policyRevision: null,
      pausedDuringThread: "never",
      conflicts: 0,
      supervision: counts
    } as unknown as ThreadActivitySnapshot;
    const section = renderActivitySection({
      status: "recorded",
      snapshot
    } as ActivityRecord);
    assert.match(section ?? "", /Hosted deliveries: 1\./);
  }
);

test(
  "a busy hosted session accepts the mention and holds it: one reservation, one cycle, no card, and the queue waits",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    const { services } = thread.daemon;
    const key = workspaceKeyOf(thread.root, process.platform);
    const tui = await openTerminal(thread);
    t.after(() => tui.close());
    const held = await tui.client.request("turn/start", {
      threadId: NATIVE_SESSION,
      input: [{ type: "text", text: "HOLD", text_elements: [] }]
    });
    const heldTurn = (held as { turn: { id: string } }).turn.id;
    assert.equal(
      await waitUntil(() => services.usage.useOf(key).activeTurns === 1),
      true
    );

    const cycles = await planningCyclesOf(thread);
    const message = await mentionOf(thread);
    assert.equal(await doneHosted(thread), true);

    assert.equal(
      countOf(readHostLog(thread.daemon.dataDir), ADD, NATIVE_SESSION),
      1
    );
    assert.equal(services.usage.useOf(key).queuedEntries, 1);
    assert.equal(await grantedFor(thread, message.id), 1);
    assert.equal(await planningCyclesOf(thread), cycles + 1);
    assert.equal((await recordsOf(thread)).length, 1);

    await tui.client.request("turn/interrupt", {
      threadId: NATIVE_SESSION,
      turnId: heldTurn
    });
    assert.equal(
      await waitUntil(() => services.usage.useOf(key).queuedEntries === 0),
      true
    );
  }
);

test(
  "a paused workspace sends nothing to the host and debits no cycle",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    await pauseWorkspace(thread);
    const cycles = await planningCyclesOf(thread);
    await mentionOf(thread);
    await passSettled(thread);
    assert.equal(
      countOf(readHostLog(thread.daemon.dataDir), ADD, NATIVE_SESSION),
      0
    );
    assert.deepEqual(await hostedRecordsOf(thread), []);
    assert.equal(await planningCyclesOf(thread), cycles);
  }
);

test(
  "a switched-off policy sends nothing to the host and debits no cycle",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    await savePolicy(thread, false);
    const cycles = await planningCyclesOf(thread);
    await mentionOf(thread);
    await passSettled(thread);
    assert.equal(
      countOf(readHostLog(thread.daemon.dataDir), ADD, NATIVE_SESSION),
      0
    );
    assert.deepEqual(await hostedRecordsOf(thread), []);
    assert.equal(await planningCyclesOf(thread), cycles);
  }
);

test(
  "an exhausted stage budget sends nothing to the host and debits no cycle",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    await editState(thread, (file) => {
      assert.ok(file.activation);
      file.activation.stages.planning = { cyclesUsed: 5, extensions: [] };
    });
    await mentionOf(thread);
    await passSettled(thread);
    assert.equal(
      countOf(readHostLog(thread.daemon.dataDir), ADD, NATIVE_SESSION),
      0
    );
    assert.deepEqual(await hostedRecordsOf(thread), []);
    assert.equal(await planningCyclesOf(thread), 5);
  }
);

test(
  "a restart with a hosted delivery in flight marks it delivery_uncertain, sends nothing again, and frees the slot to be acquired",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    const key = slotKey({
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      profile: CODEX
    });
    const before = (await stateOf(thread)).slots[key];
    assert.ok(before);
    await mentionOf(thread);
    assert.equal(await doneHosted(thread), true);

    // The delivery's answer never reached the record: the daemon goes away while it is still starting.
    await editState(thread, (file) => {
      const record = file.supervision?.records.find(
        (item) => item.turn?.hosted === true
      );
      assert.ok(record);
      record.status = "starting";
    });
    await thread.daemon.close();
    const restarted = await startHosted(
      thread.daemon.dataDir,
      thread.daemon.clock
    );
    t.after(() => restarted.close());
    const after = { ...thread, daemon: restarted };
    await passSettled(after);

    const records = await recordsOf(after);
    assert.deepEqual(
      records.map((item) => item.status),
      ["failed"]
    );
    assert.equal(records[0]?.reason, "delivery_uncertain");
    assert.equal(
      countOf(readHostLog(restarted.dataDir), ADD, NATIVE_SESSION),
      1
    );
    // The startup reconciliation frees the owners of the earlier host generation, so the slot is free again.
    const released = (await stateOf(after)).slots[key];
    assert.ok(released);
    assert.notEqual(released.endedAt, undefined);
    assert.equal(released.owner.ownerToken, undefined);
    const reply = await send(
      restarted.baseUrl,
      "POST",
      "/api/sessions/acquire",
      {
        workspaceId: thread.info.id,
        threadId: thread.threadId,
        profile: CODEX,
        expectedGeneration: released.generation
      }
    );
    assert.equal(JSON.parse(reply.text).decision, "acquired");
  }
);
