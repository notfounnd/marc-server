import assert from "node:assert/strict";
import test, { after } from "node:test";
import type { HostUse } from "../src/core/codex-host-policy.js";
import { NO_HOST_USE } from "../src/core/codex-host-policy.js";
import { readHostRecord } from "../src/daemon/codex-host-record-file.js";
import {
  TEST_GRACE_MS,
  ROOT,
  cleanDirs,
  crash,
  dirOf,
  expectReady,
  expectRefused,
  firstPidOf,
  pidAt,
  newWorld,
  recordPathOf,
  registryOf
} from "./codex-host-fake-world.js";

after(cleanDirs);

const CONSUMERS: readonly (keyof HostUse)[] = [
  "connections",
  "activeTurns",
  "queuedEntries",
  "pendingApprovals",
  "pendingReservations"
];

function useOf(consumer: keyof HostUse): HostUse {
  return { ...NO_HOST_USE, [consumer]: 1 };
}

for (const consumer of CONSUMERS) {
  test(`a host with ${consumer} in use is not stopped by its time limit`, async () => {
    const world = newWorld();
    const registry = registryOf(world, dirOf());
    await registry.ensure(ROOT);
    world.usage = useOf(consumer);
    await registry.sweep();
    world.now += TEST_GRACE_MS * 10;
    await registry.sweep();
    assert.equal(registry.phaseOf(ROOT), "ready");
    assert.deepEqual(world.killed, []);
  });
}

test("an idle host stops once its grace period has passed, counted from the first idle check", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const registry = registryOf(world, dataDir);
  await registry.ensure(ROOT);
  const pid = firstPidOf(world);
  await registry.sweep();
  world.now += TEST_GRACE_MS - 1;
  await registry.sweep();
  assert.equal(registry.phaseOf(ROOT), "ready");
  world.now += 1;
  await registry.sweep();
  assert.equal(registry.phaseOf(ROOT), "absent");
  assert.deepEqual(world.killed, [pid]);
  assert.equal((await readHostRecord(recordPathOf(dataDir)))?.host, undefined);
});

test("a crash leaves the host absent, and the next start takes the next generation", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const registry = registryOf(world, dataDir);
  expectReady(await registry.ensure(ROOT));
  crash(world, firstPidOf(world));
  assert.equal(registry.phaseOf(ROOT), "absent");
  const second = expectReady(await registry.ensure(ROOT));
  const secondPid = pidAt(world, 1);
  assert.equal(second.generation, 2);
  assert.equal(world.spawned.length, 2);
  assert.equal(
    (await readHostRecord(recordPathOf(dataDir)))?.host?.pid,
    secondPid
  );
});

test("shutdown stops every host this registry started and clears its record", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const registry = registryOf(world, dataDir);
  await registry.ensure(ROOT);
  const pid = firstPidOf(world);
  await registry.shutdown();
  assert.deepEqual(world.killed, [pid]);
  assert.equal(registry.phaseOf(ROOT), "absent");
  assert.equal((await readHostRecord(recordPathOf(dataDir)))?.host, undefined);
});

test("a daemon that died leaves its host, and the next daemon stops it after proving its identity", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  await registryOf(world, dataDir).ensure(ROOT);
  const pid = firstPidOf(world);
  const next = registryOf(world, dataDir);
  const reports = await next.reconcile();
  assert.deepEqual(
    reports.map((report) => report.outcome),
    ["stopped"]
  );
  assert.deepEqual(world.killed, [pid]);
  assert.equal((await readHostRecord(recordPathOf(dataDir)))?.host, undefined);
});

test("a reused pid is never stopped: its record is cleared and nothing is killed", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  await registryOf(world, dataDir).ensure(ROOT);
  const pid = firstPidOf(world);
  world.processes.set(pid, { startedAt: 1 });
  const reports = await registryOf(world, dataDir).reconcile();
  assert.deepEqual(
    reports.map((report) => report.outcome),
    ["cleared"]
  );
  assert.deepEqual(world.killed, []);
});

test("an unreadable table stops nothing, keeps the record, and refuses a new start", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  await registryOf(world, dataDir).ensure(ROOT);
  const pid = firstPidOf(world);
  world.tableMode = "broken";
  const next = registryOf(world, dataDir);
  const reports = await next.reconcile();
  assert.deepEqual(
    reports.map((report) => report.outcome),
    ["unknown"]
  );
  assert.deepEqual(world.killed, []);
  assert.equal((await readHostRecord(recordPathOf(dataDir)))?.host?.pid, pid);
  const refused = expectRefused(await next.ensure(ROOT));
  assert.equal(refused.reason, "host_state_unknown");
  assert.equal(world.spawned.length, 1);
});
