import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { DaemonRuntimeState } from "../src/core/types.js";
import {
  daemonStatePath,
  patchDaemonRuntimeState,
  readDaemonRuntimeState,
  removeDaemonRuntimeState,
  writeDaemonRuntimeState
} from "../src/daemon/lifecycle.js";

const PATCH_COUNT = 40;
const PID = 4242;

async function tempDataDir(t: TestContext): Promise<string> {
  const dataDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-runtime-state-")
  );
  t.after(() =>
    fs.rm(dataDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100
    })
  );
  return dataDir;
}

function stateIn(dataDir: string): DaemonRuntimeState {
  return {
    version: 1,
    pid: PID,
    startedAt: "2026-11-14T10:00:00.000Z",
    host: "127.0.0.1",
    port: 4190,
    url: "http://127.0.0.1:4190",
    dataDir,
    tokenPath: path.join(dataDir, "token"),
    logPath: path.join(dataDir, "daemon.log"),
    fingerprint: "runtime-state-test",
    mode: "detached",
    lastActivityAt: "2026-11-14T10:00:00.000Z",
    activeUiClients: 0,
    autoIdleMs: 0,
    leases: []
  };
}

/** The instant a patch with this index carries: each patch is made a second after the previous one. */
function stampOf(index: number): string {
  return new Date(Date.UTC(2026, 10, 14, 10, 0, index)).toISOString();
}

async function writeRaw(dataDir: string, text: string): Promise<void> {
  await fs.writeFile(daemonStatePath(dataDir), text, "utf8");
}

test("concurrent patches never corrupt daemon.json, and the last patch made is the one kept", async (t) => {
  const dataDir = await tempDataDir(t);
  await writeDaemonRuntimeState(stateIn(dataDir));
  const indexes = Array.from({ length: PATCH_COUNT }, (_, index) => index);
  await Promise.all(
    indexes.map((index) =>
      patchDaemonRuntimeState(dataDir, {
        lastActivityAt: stampOf(index),
        activeUiClients: index
      })
    )
  );
  const state = await readDaemonRuntimeState(dataDir);
  assert.equal(state?.pid, PID);
  assert.equal(state?.activeUiClients, PATCH_COUNT - 1);
  assert.equal(state?.lastActivityAt, stampOf(PATCH_COUNT - 1));
});

test("a truncated daemon.json makes the public reader throw, so the damage is visible", async (t) => {
  const dataDir = await tempDataDir(t);
  await writeRaw(dataDir, '{"version":1,"pid":');
  await assert.rejects(readDaemonRuntimeState(dataDir), SyntaxError);
});

test("a patch over a truncated daemon.json neither throws nor writes", async (t) => {
  const dataDir = await tempDataDir(t);
  const truncated = '{"version":1,"pid":';
  await writeRaw(dataDir, truncated);
  await patchDaemonRuntimeState(dataDir, { activeUiClients: 3 });
  assert.equal(await fs.readFile(daemonStatePath(dataDir), "utf8"), truncated);
});

test("a file holding JSON that is not a state object reads as absent", async (t) => {
  const dataDir = await tempDataDir(t);
  await writeRaw(dataDir, "[]");
  assert.equal(await readDaemonRuntimeState(dataDir), undefined);
  await writeRaw(dataDir, "42");
  assert.equal(await readDaemonRuntimeState(dataDir), undefined);
});

test("a patch queued before a removal leaves no file behind, and one queued after it writes nothing", async (t) => {
  const dataDir = await tempDataDir(t);
  await writeDaemonRuntimeState(stateIn(dataDir));
  await Promise.all([
    patchDaemonRuntimeState(dataDir, { activeUiClients: 1 }),
    removeDaemonRuntimeState(dataDir),
    patchDaemonRuntimeState(dataDir, { activeUiClients: 2 })
  ]);
  assert.equal(await readDaemonRuntimeState(dataDir), undefined);
  await assert.rejects(fs.access(daemonStatePath(dataDir)));
});
