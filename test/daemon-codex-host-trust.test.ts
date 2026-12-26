import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import {
  recordFileOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import { readHostRecord } from "../src/daemon/codex-host-record-file.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import {
  countOf,
  fakeLaunchOf,
  readHostLog
} from "./codex-host-real-process.js";

after(cleanDirs);

const REFUSALS: readonly { mode: string; reason: string }[] = [
  { mode: "untrusted", reason: "trust_untrusted" },
  { mode: "absent", reason: "trust_absent" }
];

for (const row of REFUSALS) {
  test(
    `a host whose workspace trust is ${row.mode} refuses the open before any thread/start or thread/resume`,
    { timeout: 180_000 },
    async () => {
      const dataDir = dirOf();
      const root = dirOf();
      const services = createDaemonCodexServices(dataDir, {
        socketBase: testSocketBase(dataDir),
        launch: fakeLaunchOf(dataDir, { FAKE_TRUST: row.mode }),
        graceMs: 60_000,
        sweepMs: 60_000
      });
      const answer = await services.open(root, {
        kind: "start",
        threadId: "mark-thread",
        model: "fake-model",
        reasoningEffort: "low"
      });
      assert.deepEqual(answer, { status: "refused", reason: row.reason });
      const log = readHostLog(dataDir);
      assert.equal(countOf(log, "config/read") >= 1, true);
      assert.equal(countOf(log, "thread/start"), 0);
      assert.equal(countOf(log, "thread/resume"), 0);
      const key = workspaceKeyOf(root, process.platform);
      assert.equal(
        (await readHostRecord(recordFileOf(dataDir, key)))?.sessions,
        undefined
      );
      await services.hosts.shutdown();
    }
  );
}
