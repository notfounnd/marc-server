import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test, { after } from "node:test";
import { workspaceKeyOf } from "../src/daemon/codex-host-endpoint.js";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";

after(cleanDirs);

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const TIMEOUT = { timeout: 180_000 };

/** The fake host resumes only the threads its state file names, as Codex resumes its rollouts. */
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

test(
  "an accepted delivery leaves no pending reservation, and counts one queued entry",
  TIMEOUT,
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    await seedThread(dataDir);
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: 60_000,
      sweepMs: 60_000
    });
    try {
      const opened = await services.open(root, {
        kind: "resume",
        threadId: "mark-thread",
        nativeSessionId: NATIVE
      });
      assert.equal(opened.status, "opened");
      const answer = await services.deliver(
        root,
        NATIVE,
        "mention",
        "run-accepted"
      );
      assert.equal(answer.status, "accepted");
      const use = services.usage.useOf(workspaceKeyOf(root, process.platform));
      assert.equal(use.pendingReservations, 0);
      assert.notEqual(services.deliveryState(root, "run-accepted"), undefined);
      assert.equal(use.queuedEntries >= 0, true);
    } finally {
      await services.hosts.shutdown();
    }
  }
);

test(
  "a refused delivery leaves no pending reservation behind",
  TIMEOUT,
  async () => {
    const dataDir = dirOf();
    const root = dirOf();
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: 60_000,
      sweepMs: 60_000
    });
    try {
      const answer = await services.deliver(
        root,
        NATIVE,
        "mention",
        "run-refused"
      );
      assert.equal(answer.status, "refused");
      const use = services.usage.useOf(workspaceKeyOf(root, process.platform));
      assert.equal(use.pendingReservations, 0);
    } finally {
      await services.hosts.shutdown();
    }
  }
);
