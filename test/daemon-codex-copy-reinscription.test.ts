import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import type { HostSession } from "../src/core/codex-host-record.js";
import type { ProcessRow } from "../src/core/process-table.js";
import {
  recordFileOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import {
  PROFILE,
  TIMEOUT,
  clickOf,
  ownerBinding,
  setup,
  slotOf,
  writeSlot
} from "./daemon-codex-copy-fixtures.js";

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";

/** The sessions the host record lists on disk, which is what a new generation reads back. */
async function recordedSessions(
  dataDir: string,
  root: string
): Promise<HostSession[]> {
  const file = recordFileOf(dataDir, workspaceKeyOf(root, process.platform));
  const record = JSON.parse(await fs.readFile(file, "utf8")) as {
    sessions?: HostSession[];
  };
  return record.sessions ?? [];
}

test(
  "a session another live owner holds leaves the host record, and is not tried again",
  TIMEOUT,
  async (t) => {
    const live = { rows: [] as ProcessRow[] };
    const table: ProcessTablePort = {
      list: async () => ({ status: "available", rows: live.rows })
    };
    const s = await setup(t, { table });
    assert.equal((await clickOf(s, { profile: PROFILE })).status, 200);
    const services = s.holder.services;
    assert.ok(services);
    assert.deepEqual(await recordedSessions(s.daemon.dataDir, s.root), [
      { threadId: s.threadId, nativeSessionId: NATIVE }
    ]);

    await services.hosts.shutdown();
    live.rows = [{ pid: 4242, ppid: 1, startedAt: 1000 }];
    s.clock.now += 120_000;
    await writeSlot(
      s.daemon.dataDir,
      s.workspaceId,
      s.threadId,
      ownerBinding(s.workspaceId, s.threadId, {
        ownerToken: "other-live",
        clientPid: 4242,
        clientStartedAt: 1000
      })
    );
    await services.hosts.ensure(s.root);
    assert.deepEqual(await recordedSessions(s.daemon.dataDir, s.root), []);

    // The owner's process ends, and the host starts again: the thread is not in the record, so no claim runs.
    await services.hosts.shutdown();
    live.rows = [];
    s.clock.now += 120_000;
    await services.hosts.ensure(s.root);
    assert.equal((await slotOf(s)).owner.ownerToken, "other-live");
    assert.equal(services.channelOf(s.root, NATIVE).subscribed, false);
  }
);
