import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import path from "node:path";
import test, { after } from "node:test";
import { codexRemoteCommandFor } from "../src/core/agent-launch.js";
import { createCodexCopy } from "../src/daemon/codex-host-copy.js";
import {
  endpointOf,
  socketKeyOf,
  listenUrlOf
} from "../src/daemon/codex-host-endpoint.js";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf, ROOT } from "./codex-host-fake-world.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";
import type { HostAnswer } from "../src/daemon/codex-host-entry.js";

after(cleanDirs);

const SESSION = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const ENDPOINT = "C:/state/codex-host/0123456789abcdef/app.sock";
const READY: HostAnswer = {
  status: "ready",
  workspaceKey: "0123456789abcdef",
  generation: 1,
  endpoint: ENDPOINT
};
/** The copy alone never opens a session: only the route does, after the slot is acquired. */
const NOT_OPENED = async () => ({
  status: "refused" as const,
  reason: "not_called"
});
const NOT_RELEASED = async () => undefined;

test("a host that answers gives the exact remote line and its generation on the click", async () => {
  const copy = createCodexCopy(
    {
      ensure: async () => READY,
      answers: async () => true,
      open: NOT_OPENED,
      releaseStale: NOT_RELEASED
    },
    async () => "remote"
  );
  const answer = await copy.remote(ROOT, SESSION);
  assert.deepEqual(answer, {
    status: "ready",
    text: codexRemoteCommandFor(listenUrlOf(ENDPOINT), SESSION, ROOT),
    socketUrl: listenUrlOf(ENDPOINT),
    generation: 1
  });
  assert.equal(
    answer.status === "ready" &&
      answer.text.includes(
        '"unix://C:/state/codex-host/0123456789abcdef/app.sock"'
      ),
    true
  );
});

test("a host that does not start gives its reason, and no line", async () => {
  const copy = createCodexCopy(
    {
      ensure: async () => ({ status: "refused", reason: "host_not_started" }),
      answers: async () => true,
      open: NOT_OPENED,
      releaseStale: NOT_RELEASED
    },
    async () => "remote"
  );
  assert.deepEqual(await copy.remote(ROOT, SESSION), {
    status: "unavailable",
    reason: "host_not_started"
  });
});

test("a host that starts but does not answer an RPC gives no line", async () => {
  const copy = createCodexCopy(
    {
      ensure: async () => READY,
      answers: async () => false,
      open: NOT_OPENED,
      releaseStale: NOT_RELEASED
    },
    async () => "remote"
  );
  assert.deepEqual(await copy.remote(ROOT, SESSION), {
    status: "unavailable",
    reason: "host_not_responding"
  });
});

test("services default to the no-daemon copy, and a test can ask for the remote mode", async () => {
  const dataDir = dirOf();
  const defaults = createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir)
  });
  assert.equal(await defaults.copy.mode(), "no-daemon");
  const remote = createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir),
    copyMode: async () => "remote"
  });
  assert.equal(await remote.copy.mode(), "remote");
});

test("a host that cannot start is refused on the click with its reason, and starts nothing", async () => {
  const dataDir = dirOf();
  const root = dirOf();
  const services = createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: {
      resolve: async (launchRoot) => ({
        status: "ready",
        native: { nativePath: "codex", packageEnv: {} },
        launch: {
          command: path.join(dataDir, "no-such-codex"),
          leading: [],
          cwd: launchRoot,
          env: {} as Record<string, string>
        }
      })
    },
    copyMode: async () => "remote"
  });
  const answer = await services.copy.remote(root, SESSION);
  assert.deepEqual(answer, {
    status: "unavailable",
    reason: "host_not_started"
  });
  assert.equal(services.hosts.phaseOf(root), "absent");
});

test(
  "a live host gives the line for its own endpoint and its first generation",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: 60_000,
      sweepMs: 60_000
    });
    const answer = await services.copy.remote(root, SESSION);
    const endpoint = endpointOf(
      testSocketBase(dataDir),
      socketKeyOf(dataDir, root, process.platform)
    );
    assert.deepEqual(answer, {
      status: "ready",
      text: codexRemoteCommandFor(listenUrlOf(endpoint), SESSION, root),
      socketUrl: listenUrlOf(endpoint),
      generation: 1,
      native: { nativePath: "codex", packageEnv: {} }
    });
    await services.hosts.shutdown();
  }
);
