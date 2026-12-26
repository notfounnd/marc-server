import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { openLink, type HostLink } from "../src/daemon/codex-host-link.js";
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

import {
  endpointOf,
  socketKeyOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";

after(cleanDirs);

function servicesOf(dataDir: string): CodexHostServices {
  return createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir),
    graceMs: 60_000,
    sweepMs: 60_000
  });
}

async function launchOf(
  dataDir: string,
  root: string
): Promise<CodexHostLaunch> {
  const answer = await fakeLaunchOf(dataDir).resolve(root);
  return (answer as { launch: CodexHostLaunch }).launch;
}

test(
  "a delivery to an idle thread is accepted, runs, and completes; a repeat of the same run sends nothing",
  { timeout: 240_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = servicesOf(dataDir);
    const opened = await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    const threadId = (opened as { nativeSessionId: string }).nativeSessionId;
    const key = workspaceKeyOf(root, process.platform);

    const first = await services.deliver(root, threadId, "hello", "run-idle");
    assert.deepEqual(first, {
      status: "accepted",
      runId: "run-idle",
      nativeSessionId: threadId,
      state: "accepted"
    });
    assert.equal(
      await waitUntil(
        () => services.deliveryState(root, "run-idle") === "completed"
      ),
      true
    );
    assert.equal(services.usage.useOf(key).queuedEntries, 0);

    const again = await services.deliver(root, threadId, "hello", "run-idle");
    assert.equal(again.status, "accepted");
    assert.equal(
      countOf(readHostLog(dataDir), "thread/queue/add", threadId),
      1
    );
    await services.hosts.shutdown();
  }
);

test(
  "a delivery to a busy thread is accepted and waits: it is not completed until its turn runs and ends",
  { timeout: 240_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = servicesOf(dataDir);
    const opened = await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    const threadId = (opened as { nativeSessionId: string }).nativeSessionId;
    const key = workspaceKeyOf(root, process.platform);
    const endpoint = endpointOf(
      testSocketBase(dataDir),
      socketKeyOf(dataDir, root, process.platform)
    );

    // A terminal holds a turn open on the same thread, as a person typing into the TUI would.
    const tui = (await openLink(
      PRODUCTION_HOST_PORTS,
      await launchOf(dataDir, root),
      endpoint,
      {
        onNotification: () => undefined
      }
    )) as HostLink;
    const held = await tui.client.request("turn/start", {
      threadId,
      input: [{ type: "text", text: "HOLD", text_elements: [] }]
    });
    const heldTurn = (held as { turn: { id: string } }).turn.id;
    assert.equal(
      await waitUntil(() => services.usage.useOf(key).activeTurns === 1),
      true
    );

    const queued = await services.deliver(root, threadId, "next", "run-busy");
    assert.equal(queued.status, "accepted");
    assert.equal(services.deliveryState(root, "run-busy"), "accepted");
    assert.equal(services.usage.useOf(key).queuedEntries, 1);
    // A later delivery through the same queue answers only after the first one was handled: it must not have released it.
    const later = await services.deliver(root, threadId, "after", "run-later");
    assert.equal(later.status, "accepted");
    assert.equal(services.deliveryState(root, "run-busy"), "accepted");
    assert.equal(services.usage.useOf(key).queuedEntries, 2);

    await tui.client.request("turn/interrupt", { threadId, turnId: heldTurn });
    assert.equal(
      await waitUntil(
        () => services.deliveryState(root, "run-busy") === "completed"
      ),
      true
    );
    assert.equal(
      await waitUntil(
        () => services.deliveryState(root, "run-later") === "completed"
      ),
      true
    );
    assert.equal(services.usage.useOf(key).queuedEntries, 0);
    await tui.close();
    await services.hosts.shutdown();
  }
);

test(
  "a thread that is not subscribed on the host is refused, and nothing is queued",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = servicesOf(dataDir);
    const opened = await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    assert.equal(opened.status, "opened");
    const refused = await services.deliver(
      root,
      "fake-thread-unknown",
      "hello",
      "run-other"
    );
    assert.deepEqual(refused, {
      status: "refused",
      reason: "thread_not_subscribed"
    });
    assert.equal(countOf(readHostLog(dataDir), "thread/queue/add"), 0);
    await services.hosts.shutdown();
  }
);

test(
  "the channel of a thread is linked and subscribed while its host is up, and gone once the host stops",
  { timeout: 180_000 },
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = servicesOf(dataDir);
    const opened = await services.open(root, {
      kind: "start",
      threadId: "mark-thread",
      model: "fake-model",
      reasoningEffort: "low"
    });
    const threadId = (opened as { nativeSessionId: string }).nativeSessionId;
    assert.deepEqual(services.channelOf(root, threadId), {
      linked: true,
      subscribed: true,
      busy: false
    });
    assert.deepEqual(services.channelOf(root, "fake-thread-unknown"), {
      linked: true,
      subscribed: false,
      busy: false
    });
    await services.hosts.shutdown();
    assert.deepEqual(services.channelOf(root, threadId), {
      linked: false,
      subscribed: false
    });
  }
);
