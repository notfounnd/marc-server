import assert from "node:assert/strict";
import { test } from "node:test";
import { slotKey } from "../src/core/session-slots.js";
import { countOf, readHostLog, waitUntil } from "./codex-host-real-process.js";
import {
  CODEX,
  hostedRecordsOf,
  hostedThread,
  mentionOf,
  NATIVE_SESSION,
  passSettled,
  recordsOf,
  stateOf,
  TIMEOUT,
  type HostedThread
} from "./daemon-supervision-hosted-fixtures.js";

const ADD = "thread/queue/add";

/** Waits until the first hosted delivery of the thread is recorded as done. */
function doneHosted(thread: HostedThread): Promise<boolean> {
  return waitUntil(async () =>
    (await hostedRecordsOf(thread)).some((record) => record.status === "done")
  );
}

test(
  "after the service stops the host and frees the slot, a new mention is not delivered through the host: it waits for the human's approval as a card",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t);
    const key = slotKey({
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      profile: CODEX
    });

    // The first mention reaches the hosted session through the queue, as scenario 1 covers.
    await mentionOf(thread);
    assert.equal(await doneHosted(thread), true);
    const adds = countOf(
      readHostLog(thread.daemon.dataDir),
      ADD,
      NATIVE_SESSION
    );
    assert.equal(adds, 1);

    // An explicit stop of the service: the host stops, and its generation's owners are freed.
    await thread.daemon.services.hosts.shutdown();
    const released = (await stateOf(thread)).slots[key];
    assert.ok(released);
    assert.notEqual(released.endedAt, undefined);
    assert.equal(released.owner.ownerToken, undefined);
    assert.deepEqual(
      thread.daemon.services.channelOf(thread.root, NATIVE_SESSION),
      { linked: false, subscribed: false }
    );

    // The approval path: this thread has no approval for the architect, so the pass writes a card to await it.
    const second = await mentionOf(thread);
    await passSettled(thread);

    assert.equal(
      countOf(readHostLog(thread.daemon.dataDir), ADD, NATIVE_SESSION),
      adds
    );
    assert.equal((await hostedRecordsOf(thread)).length, 1);
    const card = (await recordsOf(thread)).find(
      (record) => record.messageId === second.id
    );
    assert.ok(card);
    assert.equal(card.recipient, CODEX);
    assert.equal(card.status, "awaiting_confirmation");
    assert.equal(card.turn, undefined);
  }
);
