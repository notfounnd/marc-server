import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import test, { after } from "node:test";
import {
  endpointOf,
  socketKeyOf,
  posixPathOf
} from "../src/daemon/codex-host-endpoint.js";
import { readClients } from "../src/daemon/codex-host-clients.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf, expectReady } from "./codex-host-fake-world.js";
import { fakeLaunchOf, waitUntil } from "./codex-host-real-process.js";

after(cleanDirs);

const GRACE_MS = 200;
const PAST_GRACE_MS = 300;

/** A process that names the endpoint on its command line, as a `codex --remote` terminal does. */
function terminalNaming(endpoint: string): ChildProcess {
  const script = `setInterval(() => {}, 1000); // unix://${posixPathOf(endpoint)}`;
  return spawn(process.execPath, ["-e", script], {
    stdio: "ignore",
    windowsHide: true
  });
}

async function stopped(child: ChildProcess): Promise<void> {
  child.kill();
  await waitUntil(() => child.exitCode !== null || child.signalCode !== null);
}

test(
  "a terminal that names the host holds it past the grace period, and when it leaves the host stops",
  { timeout: 240_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    const dataDir = dirOf();
    const root = dirOf();
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: GRACE_MS,
      sweepMs: 60_000
    });
    const ready = expectReady(await services.hosts.ensure(root));
    const endpoint = endpointOf(
      testSocketBase(dataDir),
      socketKeyOf(dataDir, root, process.platform)
    );
    assert.equal(ready.endpoint, endpoint);

    const terminal = terminalNaming(endpoint);
    assert.equal(
      await waitUntil(async () => {
        const reading = await readClients(endpoint, process.platform);
        return reading.status === "available" && reading.count === 1;
      }),
      true
    );
    await services.hosts.sweep();
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "ready");

    await stopped(terminal);
    await services.hosts.sweep();
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "absent");
  }
);

test(
  "the controller link and the host itself are never counted as terminals",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: GRACE_MS,
      sweepMs: 60_000
    });
    await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    const endpoint = endpointOf(
      testSocketBase(dataDir),
      socketKeyOf(dataDir, root, process.platform)
    );
    const reading = await readClients(endpoint, process.platform);
    assert.deepEqual(reading, { status: "available", count: 0 });
    await services.hosts.shutdown();
  }
);

test(
  "a host whose table cannot be read counts as in use, and is not stopped",
  { timeout: 180_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    const dataDir = dirOf();
    const root = dirOf();
    const services: CodexHostServices = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: GRACE_MS,
      sweepMs: 60_000,
      clients: async () => ({
        status: "unavailable",
        reason: "fake_unreadable"
      })
    });
    expectReady(await services.hosts.ensure(root));
    await services.hosts.sweep();
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "ready");
    await services.hosts.shutdown();
  }
);
