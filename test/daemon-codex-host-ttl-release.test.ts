import assert from "node:assert/strict";
import { test } from "node:test";
import { slotKey } from "../src/core/session-slots.js";
import { waitUntil } from "./codex-host-real-process.js";
import {
  clickOf,
  NATIVE,
  PROFILE,
  ROUTE_OWNER,
  setup,
  slotOf
} from "./daemon-codex-copy-fixtures.js";
import {
  CODEX,
  hostedThread,
  seedHostState,
  stateOf,
  TIMEOUT
} from "./daemon-supervision-hosted-fixtures.js";

test(
  "a hosted host stopped by the TTL sweep frees the owner of its generation",
  TIMEOUT,
  async (t) => {
    const thread = await hostedThread(t, { graceMs: 0 });
    const key = slotKey({
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      profile: CODEX
    });
    const generation = thread.daemon.services.generationOf(thread.root);
    const before = (await stateOf(thread)).slots[key];
    assert.ok(before);
    assert.equal(before.owner.hostGeneration, generation);
    assert.notEqual(before.owner.ownerToken, undefined);

    await thread.daemon.services.hosts.sweep();
    const released = await waitUntil(
      async () => (await stateOf(thread)).slots[key]?.endedAt !== undefined
    );
    assert.equal(released, true);

    const after = (await stateOf(thread)).slots[key];
    assert.ok(after);
    assert.equal(after.owner.ownerToken, undefined);
  }
);

test(
  "a copy with no client, then the TTL sweep: the slot is freed, and a second copy works",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, { graceMs: 0 });
    const first = await clickOf(s, { profile: PROFILE });
    assert.equal(first.status, 200);
    const reserved = await slotOf(s);
    assert.equal(reserved.owner.ownerToken, ROUTE_OWNER);
    assert.equal(reserved.owner.hostGeneration, 1);

    const services = s.holder.services;
    assert.ok(services);
    await services.hosts.sweep();
    const released = await waitUntil(
      async () => (await slotOf(s)).endedAt !== undefined
    );
    assert.equal(released, true);
    assert.equal((await slotOf(s)).owner.ownerToken, undefined);

    const second = await clickOf(s, { profile: PROFILE });
    assert.equal(second.status, 200);
  }
);

test(
  "a copy, then a session opened on the same host, then the TTL sweep: the slot is freed",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, { graceMs: 0 });
    const copied = await clickOf(s, { profile: PROFILE });
    assert.equal(copied.status, 200);
    await seedHostState(s.daemon.dataDir, NATIVE);
    const services = s.holder.services;
    assert.ok(services);
    const opened = await services.open(s.root, {
      kind: "resume",
      threadId: s.threadId,
      nativeSessionId: NATIVE
    });
    assert.equal(opened.status, "opened");

    const before = await slotOf(s);
    assert.equal(before.owner.hostGeneration, 1);
    assert.notEqual(before.owner.ownerToken, undefined);

    await services.hosts.sweep();
    const released = await waitUntil(
      async () => (await slotOf(s)).endedAt !== undefined
    );
    assert.equal(released, true);
    assert.equal((await slotOf(s)).owner.ownerToken, undefined);
  }
);
