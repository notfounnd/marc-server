import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test, { after } from "node:test";
import { parseHostRecord } from "../src/core/codex-host-record.js";
import {
  recordFileOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import {
  countOf,
  fakeLaunchOf,
  readHostLog
} from "./codex-host-real-process.js";

after(cleanDirs);

/** The Codex native id of the session. It is never the mARC thread id, as in a real App Server. */
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const MARC_THREAD = "mark-thread";
const TIMEOUT = { timeout: 180_000 };

async function seedThread(dataDir: string): Promise<void> {
  const state = {
    nextThread: 1,
    nextTurn: 1,
    nextEntry: 1,
    threads: [NATIVE],
    held: {},
    queued: {}
  };
  await fs.writeFile(
    path.join(dataDir, "state.json"),
    JSON.stringify(state),
    "utf8"
  );
}

function servicesOf(dataDir: string) {
  return createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir),
    graceMs: 60_000,
    sweepMs: 60_000
  });
}

test(
  "a delivery reaches the host by the native id, never by the mARC thread id",
  TIMEOUT,
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    await seedThread(dataDir);
    const services = servicesOf(dataDir);
    try {
      const opened = await services.open(root, {
        kind: "resume",
        threadId: MARC_THREAD,
        nativeSessionId: NATIVE
      });
      assert.deepEqual(opened, {
        status: "opened",
        threadId: MARC_THREAD,
        nativeSessionId: NATIVE
      });
      assert.equal(services.channelOf(root, NATIVE).subscribed, true);
      assert.equal(services.channelOf(root, MARC_THREAD).subscribed, false);

      const accepted = await services.deliver(
        root,
        NATIVE,
        "mention",
        "run-native"
      );
      assert.deepEqual(accepted, {
        status: "accepted",
        runId: "run-native",
        nativeSessionId: NATIVE,
        state: "accepted"
      });
      const refused = await services.deliver(
        root,
        MARC_THREAD,
        "mention",
        "run-mark"
      );
      assert.deepEqual(refused, {
        status: "refused",
        reason: "thread_not_subscribed"
      });

      const log = readHostLog(dataDir);
      assert.equal(countOf(log, "thread/queue/add", NATIVE), 1);
      assert.equal(countOf(log, "thread/queue/add", MARC_THREAD), 0);
    } finally {
      await services.hosts.shutdown();
    }
  }
);

test(
  "the host record keeps each opened session with both of its ids",
  TIMEOUT,
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    await seedThread(dataDir);
    const services = servicesOf(dataDir);
    try {
      await services.open(root, {
        kind: "resume",
        threadId: MARC_THREAD,
        nativeSessionId: NATIVE
      });
      const key = workspaceKeyOf(root, process.platform);
      const file = recordFileOf(dataDir, key);
      const record = JSON.parse(await fs.readFile(file, "utf8")) as {
        sessions?: unknown;
      };
      assert.deepEqual(record.sessions, [
        { threadId: MARC_THREAD, nativeSessionId: NATIVE }
      ]);
    } finally {
      await services.hosts.shutdown();
    }
  }
);

test("an older record keeps only the sessions that name both ids", () => {
  const record = parseHostRecord({
    version: 1,
    workspaceKey: "key-1",
    generation: 1,
    endpoint: "endpoint-1",
    sessions: [
      NATIVE,
      { threadId: "no-native-id" },
      { threadId: MARC_THREAD, nativeSessionId: NATIVE }
    ]
  });
  assert.deepEqual(record?.sessions, [
    { threadId: MARC_THREAD, nativeSessionId: NATIVE }
  ]);
});
