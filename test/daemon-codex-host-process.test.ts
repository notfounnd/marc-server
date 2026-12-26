import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import path from "node:path";
import test, { after } from "node:test";
import {
  createCodexHostRegistry,
  type CodexHostRegistry,
  type CodexHostRegistryPorts
} from "../src/daemon/codex-host-registry.js";
import {
  endpointOf,
  socketKeyOf,
  posixPathOf
} from "../src/daemon/codex-host-endpoint.js";
import {
  PRODUCTION_HOST_PORTS,
  probeHost
} from "../src/daemon/codex-host-process.js";
import { OS_PROCESS_TABLE } from "../src/daemon/process-table-os.js";
import {
  cleanDirs,
  dirOf,
  expectReady,
  expectRefused
} from "./codex-host-fake-world.js";
import {
  fakeLaunchOf,
  identitiesOf,
  readFakeRecord,
  waitUntilGone
} from "./codex-host-real-process.js";
import { ManualTimers } from "./manual-scheduler.js";

const registries: CodexHostRegistry[] = [];
// The registry's sweeps and grace checks run on the test's own calls, so its timers are armed by hand and never fire by time.
const registryTimers = new ManualTimers();

after(async () => {
  for (const registry of registries) await registry.shutdown();
  cleanDirs();
});

/** A registry over the real spawn, clock, table and probe, with the fake Codex standing in for the CLI. */
function realRegistry(dataDir: string): CodexHostRegistry {
  const ports: CodexHostRegistryPorts = {
    ...PRODUCTION_HOST_PORTS,
    setTimer: (fire, ms) => registryTimers.setTimer(fire, ms),
    clearTimer: (handle) =>
      (handle as { cancel?(): void } | undefined)?.cancel?.()
  };
  const registry = createCodexHostRegistry({
    dataDir,
    socket: { base: testSocketBase(dataDir), platform: process.platform },
    ports,
    table: OS_PROCESS_TABLE,
    launch: fakeLaunchOf(dataDir),
    probe: (launched, endpoint) =>
      probeHost(PRODUCTION_HOST_PORTS, launched, endpoint),
    graceMs: 60_000,
    sweepMs: 60_000
  });
  registries.push(registry);
  return registry;
}

test(
  "a real host starts behind the readiness probe, and shutdown leaves no process of its tree",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const hostRecord = path.join(dataDir, "fake-host.json");
    const registry = realRegistry(dataDir);
    const ready = expectReady(await registry.ensure(root));
    assert.equal(ready.generation, 1);
    assert.equal(
      ready.endpoint,
      endpointOf(
        testSocketBase(dataDir),
        socketKeyOf(dataDir, root, process.platform)
      )
    );
    const seen = await readFakeRecord(hostRecord);
    const alive = await identitiesOf(seen);
    assert.ok(seen.args.includes(`unix://${posixPathOf(ready.endpoint)}`));
    await registry.shutdown();
    assert.equal(await waitUntilGone(alive.host), true);
    assert.equal(await waitUntilGone(alive.grandchild), true);
  }
);

test(
  "a missing executable is refused without ending the daemon",
  { timeout: 60_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const registry = createCodexHostRegistry({
      dataDir,
      socket: { base: testSocketBase(dataDir), platform: process.platform },
      ports: {
        ...PRODUCTION_HOST_PORTS,
        setTimer: () => undefined,
        clearTimer: () => undefined
      },
      table: OS_PROCESS_TABLE,
      launch: {
        resolve: async (launchRoot) => ({
          status: "ready",
          native: { nativePath: "codex", packageEnv: {} },
          launch: {
            command: path.join(dataDir, "no-such-codex"),
            leading: [],
            cwd: launchRoot,
            env: { ...process.env } as Record<string, string>
          }
        })
      },
      probe: async () => true
    });
    registries.push(registry);
    const refused = expectRefused(await registry.ensure(root));
    assert.equal(refused.reason, "host_not_started");
    assert.equal(registry.phaseOf(root), "absent");
  }
);

test(
  "the next daemon stops a real host the previous one left, once the table proves its identity",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const hostRecord = path.join(dataDir, "fake-host.json");
    expectReady(await realRegistry(dataDir).ensure(root));
    const seen = await readFakeRecord(hostRecord);
    const alive = await identitiesOf(seen);
    const reports = await realRegistry(dataDir).reconcile();
    assert.deepEqual(
      reports.map((report) => report.outcome),
      ["stopped"]
    );
    assert.equal(await waitUntilGone(alive.host), true);
    assert.equal(await waitUntilGone(alive.grandchild), true);
  }
);
