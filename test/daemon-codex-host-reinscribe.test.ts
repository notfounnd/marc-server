import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import path from "node:path";
import test, { after } from "node:test";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import {
  countOf,
  fakeLaunchOf,
  identitiesOf,
  readFakeRecord,
  readHostLog,
  waitUntil,
  waitUntilGone
} from "./codex-host-real-process.js";

after(cleanDirs);

test(
  "after the host dies, the next generation reopens the recorded session and no other",
  { timeout: 240_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: 60_000,
      sweepMs: 60_000
    });
    const opened = await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    assert.equal(opened.status, "opened");
    const nativeSessionId = (opened as { nativeSessionId: string })
      .nativeSessionId;
    const first = await readFakeRecord(path.join(dataDir, "fake-host.json"));

    process.kill(first.host, "SIGKILL");
    process.kill(first.grandchild, "SIGKILL");
    assert.equal(
      await waitUntil(() => services.hosts.phaseOf(root) === "absent"),
      true
    );

    const second = await services.hosts.ensure(root);
    assert.equal(second.status, "ready");
    assert.equal((second as { generation: number }).generation, 2);
    const reopened = await readFakeRecord(path.join(dataDir, "fake-host.json"));
    const alive = await identitiesOf(reopened);
    assert.notEqual(reopened.host, first.host);

    const log = readHostLog(dataDir);
    assert.equal(countOf(log, "thread/start"), 1);
    assert.equal(countOf(log, "thread/resume", nativeSessionId), 1);
    assert.equal(countOf(log, "thread/resume"), 1);

    await services.hosts.shutdown();
    assert.equal(await waitUntilGone(alive.host), true);
    assert.equal(await waitUntilGone(alive.grandchild), true);
  }
);
