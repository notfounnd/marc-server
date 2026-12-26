import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import test, { after } from "node:test";
import {
  recordFileOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import { openLink, type HostLink } from "../src/daemon/codex-host-link.js";
import { readHostRecord } from "../src/daemon/codex-host-record-file.js";
import {
  PRODUCTION_HOST_PORTS,
  type CodexHostLaunch
} from "../src/daemon/codex-host-process.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import {
  countOf,
  fakeLaunchOf,
  readHostLog,
  waitUntil
} from "./codex-host-real-process.js";

after(cleanDirs);

const GRACE_MS = 200;
const PAST_GRACE_MS = 300;

/** Services over a fake Codex, with a short grace period so the time limit reads as steps. */
function servicesOf(dataDir: string): CodexHostServices {
  return createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir),
    graceMs: GRACE_MS,
    sweepMs: 60_000,
    clients: async () => ({ status: "available", count: 0 })
  });
}

async function launchOf(
  dataDir: string,
  root: string
): Promise<CodexHostLaunch> {
  const answer = await fakeLaunchOf(dataDir).resolve(root);
  assert.equal(answer.status, "ready");
  return (answer as { launch: CodexHostLaunch }).launch;
}

test(
  "a turn in progress keeps the host up, and once it ends the host with only the controller link stops and reopens its sessions",
  { timeout: 240_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    const dataDir = dirOf();
    const root = dirOf();
    const services = servicesOf(dataDir);
    const key = workspaceKeyOf(root, process.platform);
    const opened = await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    assert.equal(opened.status, "opened");
    const nativeSessionId = (opened as { nativeSessionId: string })
      .nativeSessionId;
    const record = await readHostRecord(recordFileOf(dataDir, key));
    assert.deepEqual(record?.sessions, [
      { threadId: "mark-thread", nativeSessionId }
    ]);
    assert.equal(services.usage.useOf(key).connections, 0);

    const launch = await launchOf(dataDir, root);
    const endpoint = record?.endpoint ?? "";
    const tui = (await openLink(PRODUCTION_HOST_PORTS, launch, endpoint, {
      onNotification: () => undefined
    })) as HostLink;
    const turn = await tui.client.request("turn/start", {
      threadId: nativeSessionId,
      input: [{ type: "text", text: "HOLD", text_elements: [] }]
    });
    const turnId = (turn as { turn: { id: string } }).turn.id;
    assert.equal(
      await waitUntil(() => services.usage.useOf(key).activeTurns === 1),
      true
    );
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "ready");

    await tui.client.request("turn/interrupt", {
      threadId: nativeSessionId,
      turnId
    });
    assert.equal(
      await waitUntil(() => services.usage.useOf(key).activeTurns === 0),
      true
    );
    await tui.close();
    await services.hosts.sweep();
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "absent");
    assert.deepEqual(
      (await readHostRecord(recordFileOf(dataDir, key)))?.sessions,
      [{ threadId: "mark-thread", nativeSessionId }]
    );

    const again = await services.hosts.ensure(root);
    assert.equal(again.status, "ready");
    assert.equal((again as { generation: number }).generation, 2);
    const log = readHostLog(dataDir);
    assert.equal(countOf(log, "thread/start"), 1);
    assert.equal(countOf(log, "thread/resume", nativeSessionId), 1);
    await services.hosts.shutdown();
  }
);

test(
  "an idle host with nothing attached stops once its grace period has passed",
  { timeout: 180_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    const dataDir = dirOf();
    const root = dirOf();
    const services = servicesOf(dataDir);
    const answer = await services.hosts.ensure(root);
    assert.equal(answer.status, "ready");
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "ready");
    t.mock.timers.tick(PAST_GRACE_MS);
    await services.hosts.sweep();
    assert.equal(services.hosts.phaseOf(root), "absent");
    const key = workspaceKeyOf(root, process.platform);
    assert.equal(
      (await readHostRecord(recordFileOf(dataDir, key)))?.host,
      undefined
    );
  }
);
