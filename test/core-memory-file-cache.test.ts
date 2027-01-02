import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  fileCacheFor,
  WorkspaceFileCache
} from "../src/core/memory/sources/file-cache.js";
import {
  nodeFilePort,
  type FileStat,
  type MemoryFilePort
} from "../src/core/memory/sources/file-session.js";
import { readIndexedSources } from "../src/core/memory/sources/index.js";
import { tempWorkspace } from "./memory-test-helpers.js";
import { writeFileAt } from "./memory-layers-fixtures.js";
import {
  ALL_LAYERS,
  frozenStatProbe,
  insideWindowClock,
  laterClock,
  marcFile,
  probePort,
  readStatus,
  rebuildFingerprints,
  removeWorkspace,
  settingsFor,
  statNow,
  writeClosedThread
} from "./memory-source-port-helpers.js";

test("a file outside the settle window is not opened again on a second read", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const cache = new WorkspaceFileCache();
    const first = probePort(laterClock());
    await readStatus(info, cache, first.port);
    const second = probePort(laterClock());
    await readStatus(info, cache, second.port);
    assert.ok(first.opened.length > 0, "the cold read must open the files");
    assert.deepEqual(second.opened, []);
  } finally {
    await removeWorkspace(info);
  }
});

test("a file inside the settle window is opened on every read", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const clock = insideWindowClock(
      await Promise.all([
        statNow(marcFile(info, "threads/t1/SUMMARY.md")),
        statNow(marcFile(info, "threads/t1/CHAT.md")),
        statNow(marcFile(info, "threads/t1/artifacts/plano.md"))
      ])
    );
    const cache = new WorkspaceFileCache();
    const first = probePort(clock);
    await readStatus(info, cache, first.port);
    const second = probePort(clock);
    await readStatus(info, cache, second.port);
    assert.ok(first.opened.length > 0);
    assert.deepEqual(second.opened, first.opened);
    assert.deepEqual(cache.paths(), []);
  } finally {
    await removeWorkspace(info);
  }
});

test("a same-size rewrite inside the settle window is read again when the stat is unchanged", async () => {
  const info = await tempWorkspace();
  try {
    const summaryPath = marcFile(info, "threads/t1/SUMMARY.md");
    const before = "# Summary - Alfa\n\nThread: `t1`\n\nTexto um.\n";
    const after = "# Summary - Alfa\n\nThread: `t1`\n\nTexto oi.\n";
    assert.equal(Buffer.byteLength(before), Buffer.byteLength(after));
    assert.notEqual(before, after);
    await writeFileAt(summaryPath, before);
    // The real stat of the first write, handed back unchanged by both reads.
    const frozenStat = await statNow(summaryPath);
    const frozen = new Map([[summaryPath, frozenStat]]);
    const clock = insideWindowClock([frozenStat]);
    const statsSeen: Array<FileStat | undefined> = [];
    const cache = new WorkspaceFileCache();
    const first = frozenStatProbe(clock, frozen, statsSeen);
    const firstFingerprints = await readStatus(info, cache, first.port);
    await writeFileAt(summaryPath, after);
    const second = frozenStatProbe(clock, frozen, statsSeen);
    const secondFingerprints = await readStatus(info, cache, second.port);
    const keyOf = (stat: FileStat): string =>
      [stat.size, stat.mtimeNs, stat.ctimeNs, stat.ino].join(":");
    const keysSeen = statsSeen
      .filter((stat): stat is FileStat => stat !== undefined)
      .map(keyOf);
    assert.deepEqual(keysSeen, [keyOf(frozenStat), keyOf(frozenStat)]);
    assert.equal(firstFingerprints.length, 1);
    assert.notEqual(
      secondFingerprints[0]?.sha256,
      firstFingerprints[0]?.sha256
    );
    assert.deepEqual(secondFingerprints, await rebuildFingerprints(info));
    assert.deepEqual(first.opened, [summaryPath]);
    assert.deepEqual(second.opened, [summaryPath]);
  } finally {
    await removeWorkspace(info);
  }
});

test("a same-size rewrite inside the settle window is seen on the next read, on the real filesystem", async () => {
  const info = await tempWorkspace();
  try {
    const summaryPath = marcFile(info, "threads/t1/SUMMARY.md");
    const before = "# Summary - Alfa\n\nThread: `t1`\n\nTexto um.\n";
    const after = "# Summary - Alfa\n\nThread: `t1`\n\nTexto oi.\n";
    assert.equal(Buffer.byteLength(before), Buffer.byteLength(after));
    await writeFileAt(summaryPath, before);
    const cache = new WorkspaceFileCache();
    const first = probePort(insideWindowClock([await statNow(summaryPath)]));
    const firstFingerprints = await readStatus(info, cache, first.port);
    await writeFileAt(summaryPath, after);
    const second = probePort(insideWindowClock([await statNow(summaryPath)]));
    const secondFingerprints = await readStatus(info, cache, second.port);
    assert.notEqual(
      secondFingerprints[0]?.sha256,
      firstFingerprints[0]?.sha256
    );
    assert.deepEqual(secondFingerprints, await rebuildFingerprints(info));
    assert.deepEqual(second.opened, [summaryPath]);
  } finally {
    await removeWorkspace(info);
  }
});

test("the rebuild opens every file on every read, even after a status read has warmed the cache", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const cold = probePort(laterClock());
    await readIndexedSources(info, settingsFor([]), ALL_LAYERS, cold.port);
    await readStatus(info, fileCacheFor(info), probePort(laterClock()).port);
    const warm = probePort(laterClock());
    await readStatus(info, fileCacheFor(info), warm.port);
    const rebuild = probePort(laterClock());
    await readIndexedSources(info, settingsFor([]), ALL_LAYERS, rebuild.port);
    assert.ok(cold.opened.length > 0);
    assert.deepEqual(warm.opened, []);
    assert.deepEqual(rebuild.opened, cold.opened);
  } finally {
    await removeWorkspace(info);
  }
});

test("one status read opens each file once, even when facts and hash are both missing", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const probe = probePort(laterClock());
    await readStatus(info, new WorkspaceFileCache(), probe.port);
    assert.ok(probe.opened.length > 0);
    assert.equal(new Set(probe.opened).size, probe.opened.length);
  } finally {
    await removeWorkspace(info);
  }
});

test("a changed SUMMARY.md title reopens the summary and the chat only for the new hash", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const cache = new WorkspaceFileCache();
    await readStatus(info, cache, probePort(laterClock()).port);
    await writeFileAt(
      marcFile(info, "threads/t1/SUMMARY.md"),
      "# Summary - Gama\n\nThread: `t1`\n\nGama.\n"
    );
    const probe = probePort(laterClock());
    const fingerprints = await readStatus(info, cache, probe.port);
    assert.deepEqual(fingerprints, await rebuildFingerprints(info));
    assert.equal(
      probe.opened.filter((file) => file.endsWith("CHAT.md")).length,
      1
    );
    assert.equal(
      probe.opened.filter((file) => file.endsWith("SUMMARY.md")).length,
      1
    );
  } finally {
    await removeWorkspace(info);
  }
});

test("the entry of a removed file leaves the cache", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const cache = new WorkspaceFileCache();
    await readStatus(info, cache, probePort(laterClock()).port);
    assert.equal(cache.paths().length, 3);
    await fs.rm(marcFile(info, "threads/t1/artifacts/plano.md"));
    await readStatus(info, cache, probePort(laterClock()).port);
    assert.deepEqual(cache.paths(), [
      marcFile(info, "threads/t1/CHAT.md"),
      marcFile(info, "threads/t1/SUMMARY.md")
    ]);
  } finally {
    await removeWorkspace(info);
  }
});

test("unreadable files yield no source and leave no cache entry", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const unreadable: MemoryFilePort = {
      ...nodeFilePort,
      readFile: async () => undefined,
      now: laterClock
    };
    const cache = new WorkspaceFileCache();
    const fingerprints = await readStatus(info, cache, unreadable);
    assert.deepEqual(fingerprints, []);
    assert.deepEqual(cache.paths(), []);
  } finally {
    await removeWorkspace(info);
  }
});

test("each workspace has its own file cache, and the same workspace always gets the same one", async () => {
  const first = await tempWorkspace();
  const second = await tempWorkspace();
  try {
    assert.notEqual(fileCacheFor(first), fileCacheFor(second));
    assert.equal(fileCacheFor(first), fileCacheFor(first));
  } finally {
    await removeWorkspace(first);
    await removeWorkspace(second);
  }
});

test("two concurrent status reads with one cache both return the rebuild's fingerprints", async () => {
  const info = await tempWorkspace();
  try {
    await writeClosedThread(info);
    const cache = new WorkspaceFileCache();
    const [first, second] = await Promise.all([
      readStatus(info, cache, probePort(laterClock()).port),
      readStatus(info, cache, probePort(laterClock()).port)
    ]);
    const expected = await rebuildFingerprints(info);
    assert.deepEqual(first, expected);
    assert.deepEqual(second, expected);
  } finally {
    await removeWorkspace(info);
  }
});
