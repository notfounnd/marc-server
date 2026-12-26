import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { NO_HOST_USE, type HostUse } from "../src/core/codex-host-policy.js";
import type { CodexHostLaunchPort } from "../src/daemon/codex-host-launch.js";
import { readHostRecord } from "../src/daemon/codex-host-record-file.js";
import {
  createCodexHostRegistry,
  type CodexHostRegistry
} from "../src/daemon/codex-host-registry.js";
import { testSocketBase } from "./codex-host-socket-base.js";
import {
  PLATFORM,
  ROOT,
  cleanDirs,
  dirOf,
  expectReady,
  expectRefused,
  firstPidOf,
  launchOf,
  newWorld,
  portsOf,
  probeFrom,
  recordPathOf,
  tableOf,
  type FakeWorld
} from "./codex-host-fake-world.js";

after(cleanDirs);

/** Timers that never fire during a test, so the sweeper cannot read the uses behind the test's back. */
const NEVER = 10_000_000;
const BUSY: HostUse = { ...NO_HOST_USE, connections: 1 };
type Resolution = Awaited<ReturnType<CodexHostLaunchPort["resolve"]>>;

/** A real executable file, so its signature (path, size, date) is read from disk. */
function executableIn(dir: string, name: string, size: number): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, "x".repeat(size));
  return file;
}

/**
 * A registry whose host runs the executable the test holds. The launch resolves that executable and reports it, so a
 * replacement is a real change of path, size and date. The uses come from `usage`, one call at a time.
 */
function registryWith(
  world: FakeWorld,
  dataDir: string,
  exe: { path: string },
  usage: () => HostUse
): {
  registry: CodexHostRegistry;
  failSubstitute: { mode: "substitute" | "refused"; onResolve: () => void };
} {
  const base = launchOf(world);
  const failSubstitute: {
    mode: "substitute" | "refused";
    onResolve: () => void;
  } = {
    onResolve: () => undefined,
    mode: "substitute"
  };
  // The substitute mode expects a ready answer and replaces its executable; the refused mode answers as a missing CLI.
  const RESOLVE_BY_MODE = {
    refused: async (): Promise<Resolution> => ({
      status: "refused",
      reason: "codex_cli_missing"
    }),
    substitute: async (root: string): Promise<Resolution> => {
      const answer = await base.resolve(root);
      assert.equal(answer.status, "ready");
      const ready = answer as Extract<Resolution, { status: "ready" }>;
      return {
        status: "ready",
        launch: { ...ready.launch, command: exe.path }
      } as Resolution;
    }
  };
  const launch: CodexHostLaunchPort = {
    resolve: async (root) => {
      failSubstitute.onResolve();
      return RESOLVE_BY_MODE[failSubstitute.mode](root);
    },
    executable: async () => exe.path
  };
  const registry = createCodexHostRegistry({
    dataDir,
    socket: { base: testSocketBase(dataDir), platform: PLATFORM },
    ports: portsOf(world),
    table: tableOf(world),
    launch,
    probe: probeFrom(world),
    usageOf: async () => usage(),
    graceMs: NEVER,
    sweepMs: NEVER
  });
  return { registry, failSubstitute };
}

/**
 * A host started on the first executable. The executable is then changed on disk to another one, of another size, so
 * the next use of the ready host sees a replacement. The uses are idle unless a test says otherwise.
 */
async function replaceable(usage: () => HostUse = () => NO_HOST_USE) {
  const world = newWorld();
  const dataDir = dirOf();
  const dir = dirOf();
  const exe = { path: executableIn(dir, "old.exe", 3) };
  const { registry, failSubstitute } = registryWith(world, dataDir, exe, usage);
  expectReady(await registry.ensure(ROOT));
  exe.path = executableIn(dir, "new.exe", 5);
  return { world, dataDir, registry, failSubstitute };
}

test("two uses that meet a changed executable stop the old host once and start the new one once", async () => {
  const { world, registry } = await replaceable();
  const [first, second] = await Promise.all([
    registry.ensure(ROOT),
    registry.ensure(ROOT)
  ]);
  assert.equal(world.killed.length, 1);
  assert.equal(world.spawned.length, 2);
  assert.equal(expectReady(first).generation, 2);
  assert.deepEqual(first, second);
});

test("a use that arrives during the decision waits for it, and gets the new host, never the old ready one", async () => {
  const { world, registry, failSubstitute } = await replaceable();
  // The launch port is called when the decision starts, so the test awaits that call instead of a turn of the loop.
  const entered = new Promise<void>((resolve) => {
    failSubstitute.onResolve = resolve;
  });
  const first = registry.ensure(ROOT);
  await entered;
  const second = await registry.ensure(ROOT);
  assert.equal(expectReady(await first).generation, 2);
  assert.equal(expectReady(second).generation, 2);
  assert.equal(world.killed.length, 1);
});

test("a use that reappears at the reconfirmation keeps the current host: no stop, no start", async () => {
  const reads: HostUse[] = [];
  const { world, registry } = await replaceable(() => reads.shift() ?? BUSY);
  reads.push(NO_HOST_USE, BUSY);
  const answer = await registry.ensure(ROOT);
  assert.equal(expectReady(answer).generation, 1);
  assert.equal(world.killed.length, 0);
  assert.equal(world.spawned.length, 1);
  assert.equal(reads.length, 0);
});

test("a substitute that fails after the old host stopped answers refused, and no host is ready", async () => {
  const { world, registry, failSubstitute } = await replaceable();
  failSubstitute.mode = "refused";
  expectRefused(await registry.ensure(ROOT));
  assert.equal(world.killed.length, 1);
  assert.notEqual(registry.phaseOf(ROOT), "ready");
});

test("the native sessions survive the new generation, and a late exit of the old host does not release the new one", async () => {
  const { world, dataDir, registry } = await replaceable();
  const oldChild = world.children.get(firstPidOf(world));
  await registry.recordSession(ROOT, {
    threadId: "thread-1",
    nativeSessionId: "native-1"
  });
  assert.equal(expectReady(await registry.ensure(ROOT)).generation, 2);
  const record = await readHostRecord(recordPathOf(dataDir));
  assert.deepEqual(record?.sessions, [
    { threadId: "thread-1", nativeSessionId: "native-1" }
  ]);
  oldChild?.emit("exit", 0, null);
  assert.equal(registry.phaseOf(ROOT), "ready");
  assert.equal(expectReady(await registry.ensure(ROOT)).generation, 2);
});
