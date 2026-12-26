import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import path from "node:path";
import test, { after } from "node:test";
import { recallMemory } from "../src/core/workspace-memory.js";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { createDaemonServer } from "../src/daemon/server.js";
import { stopDaemonServer } from "../src/daemon/run.js";
import { loadDaemonConfig } from "../src/daemon/config.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import {
  fakeLaunchOf,
  identitiesOf,
  readFakeRecord,
  waitUntilGone
} from "./codex-host-real-process.js";

after(cleanDirs);

test(
  "the server carries the injected Codex services, and stopping it stops the host it started",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const codexHosts = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir)
    });
    const config = await loadDaemonConfig({
      dataDir,
      token: "secret",
      port: 0
    });
    const server = await createDaemonServer(config, {
      memoryRecall: recallMemory,
      codexHosts
    });
    assert.equal(server.codexHosts, codexHosts);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const opened = await codexHosts.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    assert.equal(opened.status, "opened");
    const seen = await readFakeRecord(path.join(dataDir, "fake-host.json"));
    const alive = await identitiesOf(seen);
    await stopDaemonServer(server);
    assert.equal(await waitUntilGone(alive.host), true);
    assert.equal(await waitUntilGone(alive.grandchild), true);
  }
);
