import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { endpointOf, socketKeyOf } from "../src/daemon/codex-host-endpoint.js";
import { testSocketBase } from "./codex-host-socket-base.js";
import { readHostRecord } from "../src/daemon/codex-host-record-file.js";
import {
  PLATFORM,
  ROOT,
  cleanDirs,
  dirOf,
  expectReady,
  expectRefused,
  firstPidOf,
  newWorld,
  recordPathOf,
  registryOf
} from "./codex-host-fake-world.js";

after(cleanDirs);

test("concurrent callers start one host and all see it ready with its generation and endpoint", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const registry = registryOf(world, dataDir);
  const [first, second] = await Promise.all([
    registry.ensure(ROOT),
    registry.ensure(ROOT)
  ]);
  assert.equal(world.spawned.length, 1);
  assert.deepEqual(first, second);
  const ready = expectReady(first);
  assert.equal(ready.generation, 1);
  assert.equal(
    ready.endpoint,
    endpointOf(testSocketBase(dataDir), socketKeyOf(dataDir, ROOT, PLATFORM))
  );
  assert.equal(registry.phaseOf(ROOT), "ready");
});

test("the record holds the host identity before the readiness probe runs", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const seen: unknown[] = [];
  const registry = registryOf(world, dataDir, async () => {
    const record = await readHostRecord(recordPathOf(dataDir));
    seen.push(record?.host);
    return true;
  });
  await registry.ensure(ROOT);
  const pid = firstPidOf(world);
  assert.deepEqual(seen, [{ pid, startedAt: 1_000 + pid }]);
});

test("a host that does not answer is stopped, its record is left without a host, and the start is refused", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  world.probeAnswer = false;
  const registry = registryOf(world, dataDir);
  const refused = expectRefused(await registry.ensure(ROOT));
  assert.equal(refused.reason, "host_not_ready");
  assert.deepEqual(world.killed, [firstPidOf(world)]);
  assert.equal(registry.phaseOf(ROOT), "absent");
  assert.equal((await readHostRecord(recordPathOf(dataDir)))?.host, undefined);
});

test("a host whose start instant cannot be read is stopped and the start is refused", async () => {
  const world = newWorld();
  world.startMode = "omitted";
  const registry = registryOf(world, dirOf());
  const refused = expectRefused(await registry.ensure(ROOT));
  assert.equal(refused.reason, "host_identity_unknown");
  assert.deepEqual(world.killed, [firstPidOf(world)]);
});

test("a launch that is refused starts nothing", async () => {
  const world = newWorld();
  world.launchMode = "refused";
  const registry = registryOf(world, dirOf());
  const refused = expectRefused(await registry.ensure(ROOT));
  assert.equal(refused.reason, "codex_cli_missing");
  assert.deepEqual(world.spawned, []);
});

test("a socket file that a dead host left is removed before the next host starts, and its folder is kept", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const endpoint = endpointOf(
    testSocketBase(dataDir),
    socketKeyOf(dataDir, ROOT, PLATFORM)
  );
  fs.mkdirSync(path.dirname(endpoint), { recursive: true });
  fs.writeFileSync(endpoint, "stale");
  expectReady(await registryOf(world, dataDir).ensure(ROOT));
  assert.equal(fs.existsSync(endpoint), false);
  assert.equal(fs.existsSync(path.dirname(endpoint)), true);
});

test("the daemon creates the socket base and never the workspace's socket folder", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const ready = expectReady(await registryOf(world, dataDir).ensure(ROOT));
  assert.equal(fs.existsSync(testSocketBase(dataDir)), true);
  assert.equal(fs.existsSync(path.dirname(ready.endpoint)), false);
});
test("a socket base that cannot be created refuses the start before any launch", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const blocker = path.join(dataDir, "blocker");
  fs.writeFileSync(blocker, "a file, not a folder");
  const registry = registryOf(
    world,
    dataDir,
    undefined,
    path.join(blocker, "h")
  );
  const refused = expectRefused(await registry.ensure(ROOT));
  assert.equal(refused.reason, "host_not_started");
  assert.deepEqual(world.spawned, []);
});
test("a socket base over the limit is refused, whatever the data directory", async () => {
  const world = newWorld();
  const dataDir = dirOf();
  const longBase = path.join(dataDir, "b".repeat(100));
  const refused = expectRefused(
    await registryOf(world, dataDir, undefined, longBase).ensure(ROOT)
  );
  assert.equal(refused.reason, "endpoint_path_too_long");
  assert.equal(fs.existsSync(longBase), false);
  assert.deepEqual(world.spawned, []);
});
test("an endpoint over the socket limit is refused before any launch", async () => {
  const world = newWorld();
  const longDir = path.join(dirOf(), "d".repeat(100));
  const registry = registryOf(world, longDir);
  const refused = expectRefused(await registry.ensure(ROOT));
  assert.equal(refused.reason, "endpoint_path_too_long");
  assert.deepEqual(world.spawned, []);
});
