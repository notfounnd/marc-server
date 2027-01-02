import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { WorkspaceFileCache } from "../src/core/memory/sources/file-cache.js";
import {
  FileSession,
  isSettled,
  nodeFilePort,
  type FileStat,
  type MemoryFilePort
} from "../src/core/memory/sources/file-session.js";
import { readSourceFingerprints } from "../src/core/memory/sources/index.js";
import { tempWorkspace } from "./memory-test-helpers.js";
import {
  ALL_LAYERS,
  laterClock,
  marcFile,
  probePort,
  removeWorkspace,
  settingsFor,
  writeClosedThread
} from "./memory-source-port-helpers.js";

test("a size mismatch between stat and content is not cached", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const grown: MemoryFilePort = {
      ...nodeFilePort,
      lstat: async (filePath) => {
        const stat = await nodeFilePort.lstat(filePath);
        return stat && { ...stat, size: stat.size + 1n };
      },
      now: laterClock
    };
    const cache = new WorkspaceFileCache();
    await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      grown
    );
    const probe = probePort(laterClock(), grown);
    await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      probe.port
    );
    assert.ok(probe.opened.length > 0);
    assert.deepEqual(cache.paths(), []);
  } finally {
    await removeWorkspace(info);
  }
});

test("a file whose time is in the future is never cached", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const cache = new WorkspaceFileCache();
    const first = probePort(Date.now() - 60_000);
    await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      first.port
    );
    const second = probePort(Date.now() - 60_000);
    await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      second.port
    );
    assert.ok(first.opened.length > 0);
    assert.deepEqual(second.opened, first.opened);
  } finally {
    await removeWorkspace(info);
  }
});

test("a link that replaces a cached file is refused even when the cache is warm", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const summaryPath = marcFile(info, "threads/t1/SUMMARY.md");
    const linked = new Set<string>();
    const port: MemoryFilePort = {
      ...nodeFilePort,
      lstat: async (filePath) => {
        const stat = await nodeFilePort.lstat(filePath);
        return (
          stat && {
            ...stat,
            isSymbolicLink: stat.isSymbolicLink || linked.has(filePath)
          }
        );
      },
      now: laterClock
    };
    const cache = new WorkspaceFileCache();
    await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      port
    );
    linked.add(summaryPath);
    const after = await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      port
    );
    assert.deepEqual(after, []);
    assert.equal(cache.paths().includes(summaryPath), false);
  } finally {
    await removeWorkspace(info);
  }
});

test("a directory junction that replaces the cached .marc folder is refused", async () => {
  const info = await tempWorkspace();
  const outside = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-memory-outside-")
  );
  try {
    await writeClosedThread(info);
    const cache = new WorkspaceFileCache();
    await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      probePort(laterClock()).port
    );
    assert.ok(cache.paths().length > 0);
    const moved = path.join(outside, "marc");
    await fs.rename(info.marcPath, moved);
    await fs.symlink(moved, info.marcPath, "junction");
    const after = await readSourceFingerprints(
      info,
      settingsFor([]),
      ALL_LAYERS,
      cache,
      probePort(laterClock()).port
    );
    assert.deepEqual(after, []);
  } finally {
    await fs.rmdir(info.marcPath).catch(() => undefined);
    await removeWorkspace(info);
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test("a file session reports the modification time that Node reports", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const summaryPath = marcFile(info, "threads/t1/SUMMARY.md");
    const session = new FileSession(info.rootPath, nodeFilePort);
    const file = await session.file(summaryPath);
    assert.equal(file?.mtimeMs, (await fs.lstat(summaryPath)).mtimeMs);
  } finally {
    await removeWorkspace(info);
  }
});

test("a file settles exactly two seconds after its newest change", () => {
  const stat = (mtimeNs: bigint, ctimeNs: bigint): FileStat => ({
    isFile: true,
    isSymbolicLink: false,
    size: 1n,
    mtimeNs,
    ctimeNs,
    ino: 1n
  });
  const ms = (value: bigint): bigint => value * 1_000_000n;
  const base = 1_700_000_000_000n;
  assert.equal(isSettled(stat(ms(base), ms(base)), Number(base) + 2000), true);
  assert.equal(isSettled(stat(ms(base), ms(base)), Number(base) + 1999), false);
  assert.equal(
    isSettled(stat(ms(base), ms(base + 5000n)), Number(base) + 2000),
    false
  );
  assert.equal(
    isSettled(stat(ms(base + 3000n), ms(base)), Number(base) + 2000),
    false
  );
});
