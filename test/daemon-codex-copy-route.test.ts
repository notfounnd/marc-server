import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import type { ProcessRow } from "../src/core/process-table.js";
import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import {
  NATIVE,
  OWNER_BEFORE,
  PROFILE,
  ROUTE_OWNER,
  TIMEOUT,
  clickOf,
  lineOf,
  ownerBinding,
  setup,
  slotOf,
  socketOf,
  writeSlot
} from "./daemon-codex-copy-fixtures.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";

test(
  "a click on an ended slot gives the exact line, and writes the owner under the host generation",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {});
    const reply = await clickOf(s, {
      profile: PROFILE,
      nativeSessionId: "forged-id"
    });
    assert.equal(reply.status, 200);
    assert.deepEqual(JSON.parse(reply.text), {
      status: "ready",
      text: lineOf(s),
      socketUrl: socketOf(s),
      sessionId: NATIVE,
      nativePath: "codex",
      packageEnv: {}
    });
    const slot = await slotOf(s);
    assert.equal(slot.owner.hostGeneration, 1);
    assert.equal(slot.owner.ownerToken, ROUTE_OWNER);
    assert.equal(slot.generation, 2);
  }
);

test(
  "a host that does not come up gives 409 with its reason, and writes no owner",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {
      launch: (dataDir) => ({
        resolve: async (root: string) => ({
          status: "ready",
          native: { nativePath: "codex", packageEnv: {} },
          launch: {
            command: path.join(dataDir, "no-such-codex"),
            leading: [],
            cwd: root,
            env: {} as Record<string, string>
          }
        })
      })
    });
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 409);
    assert.deepEqual(JSON.parse(reply.text), {
      status: "unavailable",
      reason: "host_not_started"
    });
    const slot = await slotOf(s);
    assert.equal(slot.owner.ownerToken, OWNER_BEFORE);
    assert.equal(slot.owner.hostGeneration, undefined);
  }
);

test("a slot that cannot copy is refused before any owner work", async (t) => {
  const s = await setup(t, { copyMode: "no-daemon" });
  const reply = await clickOf(s, { profile: PROFILE });
  assert.equal(reply.status, 409);
  const body = JSON.parse(reply.text) as { status: string; reason: string };
  assert.deepEqual(
    { status: body.status, reason: body.reason },
    { status: "blocked", reason: "not_copyable" }
  );
  assert.equal((await slotOf(s)).owner.ownerToken, OWNER_BEFORE);
});

test(
  "a live owner of the slot refuses the click, and nothing is opened",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {
      table: {
        list: async () => ({
          status: "available",
          rows: [{ pid: 4242, ppid: 1, startedAt: 1000 }]
        })
      }
    });
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 409);
    const body = JSON.parse(reply.text) as { status: string; reason: string };
    assert.deepEqual(
      { status: body.status, reason: body.reason },
      { status: "blocked", reason: "not_copyable" }
    );
    const slot = await slotOf(s);
    assert.equal(slot.owner.ownerToken, OWNER_BEFORE);
    assert.equal(slot.owner.hostGeneration, undefined);
  }
);

test(
  "a second click reuses the owner the host holds under the same generation",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {});
    const first = await clickOf(s, { profile: PROFILE });
    assert.equal(first.status, 200);
    const afterFirst = await slotOf(s);
    // The presence caches the process table for two seconds on the fixed test clock. The clock moves past that
    // window, so the second click reads the host as it stands after the first click, as production would.
    s.clock.now += 5_000;
    const second = await clickOf(s, { profile: PROFILE });
    assert.equal(second.status, 200);
    assert.deepEqual(JSON.parse(second.text), {
      status: "ready",
      text: lineOf(s),
      socketUrl: socketOf(s),
      sessionId: NATIVE,
      nativePath: "codex",
      packageEnv: {}
    });
    const afterSecond = await slotOf(s);
    assert.equal(afterSecond.generation, afterFirst.generation);
    assert.equal(afterSecond.owner.ownerToken, afterFirst.owner.ownerToken);
  }
);

test(
  "a host that refuses the open gives 409 with its reason, and releases the owner it took",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {
      launch: (dataDir) => fakeLaunchOf(dataDir, { FAKE_TRUST: "untrusted" })
    });
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 409);
    assert.equal(JSON.parse(reply.text).status, "unavailable");
    const slot = await slotOf(s);
    assert.notEqual(slot.owner.ownerToken, ROUTE_OWNER);
  }
);

test(
  "stopping the host frees the owner it held under its generation",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {});
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 200);
    assert.equal((await slotOf(s)).owner.ownerToken, ROUTE_OWNER);
    await s.holder.services?.hosts.shutdown();
    const slot = await slotOf(s);
    assert.notEqual(slot.owner.ownerToken, ROUTE_OWNER);
  }
);

test(
  "a daemon start frees the owners of every earlier generation",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {});
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 200);
    await s.holder.services?.releaseStaleOwners();
    const slot = await slotOf(s);
    assert.notEqual(slot.owner.ownerToken, ROUTE_OWNER);
  }
);

test(
  "a new generation reopens the session and moves its owner to that generation",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {});
    assert.equal((await clickOf(s, { profile: PROFILE })).status, 200);
    const services = s.holder.services;
    assert.ok(services);
    await services.hosts.shutdown();
    const answer = await services.hosts.ensure(s.root);
    assert.equal(answer.status, "ready");
    const slot = await slotOf(s);
    assert.equal(slot.owner.hostGeneration, 2);
    assert.equal(slot.owner.ownerToken, ROUTE_OWNER);
    assert.equal(services.channelOf(s.root, NATIVE).subscribed, true);
  }
);

test(
  "a session another live owner holds is not reopened on the new generation",
  TIMEOUT,
  async (t) => {
    const live = { rows: [] as ProcessRow[] };
    const table: ProcessTablePort = {
      list: async () => ({ status: "available", rows: live.rows })
    };
    const s = await setup(t, { table });
    assert.equal((await clickOf(s, { profile: PROFILE })).status, 200);
    const services = s.holder.services;
    assert.ok(services);
    await services.hosts.shutdown();
    live.rows = [{ pid: 4242, ppid: 1, startedAt: 1000 }];
    s.clock.now += 120_000;
    await writeSlot(
      s.daemon.dataDir,
      s.workspaceId,
      s.threadId,
      ownerBinding(s.workspaceId, s.threadId, {
        ownerToken: "other-live",
        clientPid: 4242,
        clientStartedAt: 1000
      })
    );
    const answer = await services.hosts.ensure(s.root);
    assert.equal(answer.status, "ready");
    assert.equal((await slotOf(s)).owner.ownerToken, "other-live");
    assert.equal(services.channelOf(s.root, NATIVE).subscribed, false);
  }
);
