import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import type { SourceFingerprint } from "../src/core/memory/sources/contract.js";
import type { WorkspaceFileCache } from "../src/core/memory/sources/file-cache.js";
import {
  readIndexedSources,
  readSourceFingerprints
} from "../src/core/memory/sources/index.js";
import {
  nodeFilePort,
  type FileStat,
  type MemoryFilePort
} from "../src/core/memory/sources/file-session.js";
import type {
  WorkspaceDocumentSource,
  WorkspaceInfo,
  WorkspaceSettings
} from "../src/core/types.js";
import type { MemoryLayer } from "../src/core/memory/types.js";
import {
  chatMessage,
  summary,
  writeArtifact,
  writeFileAt
} from "./memory-layers-fixtures.js";

export const ALL_LAYERS: readonly MemoryLayer[] = [0, 1, 2];

/** A far-future clock: every real file written by a test is settled. */
export function laterClock(): number {
  return Date.now() + 60_000;
}

/** The real stat of a file as it is now. */
export async function statNow(filePath: string): Promise<FileStat> {
  const stat = await nodeFilePort.lstat(filePath);
  assert.ok(stat, `${filePath} must exist`);
  return stat;
}

/**
 * A clock 500 ms after the newest change of the oldest given file. Every given
 * file is then inside the settle window, whatever the speed of the machine.
 */
export function insideWindowClock(stats: readonly FileStat[]): number {
  const newestMs = stats.map((stat) =>
    Math.max(
      Number(stat.mtimeNs / 1_000_000n),
      Number(stat.ctimeNs / 1_000_000n)
    )
  );
  return Math.min(...newestMs) + 500;
}

export type PortProbe = { port: MemoryFilePort; opened: string[] };

/** The real port with a fixed clock; every content read is recorded in order. */
export function probePort(
  nowMs: number,
  base: MemoryFilePort = nodeFilePort
): PortProbe {
  const opened: string[] = [];
  const port: MemoryFilePort = {
    lstat: (filePath) => base.lstat(filePath),
    readFile: async (filePath) => {
      opened.push(filePath);
      return base.readFile(filePath);
    },
    now: () => nowMs
  };
  return { port, opened };
}

/**
 * A probe whose lstat hands back the frozen stat of each frozen path, and the
 * real stat of every other path. Each stat it hands back is recorded in order.
 */
export function frozenStatProbe(
  nowMs: number,
  frozen: ReadonlyMap<string, FileStat>,
  statsSeen: Array<FileStat | undefined>
): PortProbe {
  return probePort(nowMs, {
    lstat: async (filePath) => {
      const stat = frozen.get(filePath) ?? (await nodeFilePort.lstat(filePath));
      statsSeen.push(stat);
      return stat;
    },
    readFile: nodeFilePort.readFile,
    now: () => nowMs
  });
}

export function marcFile(info: WorkspaceInfo, relativePath: string): string {
  return path.join(info.marcPath, ...relativePath.split("/"));
}

export function rootFile(info: WorkspaceInfo, relativePath: string): string {
  return path.join(info.rootPath, ...relativePath.split("/"));
}

export function settingsFor(
  documentSources: WorkspaceDocumentSource[]
): WorkspaceSettings {
  return {
    memory: {
      autoRebuild: true,
      embeddingBatchSize: 4,
      documentSources
    },
    activation: { cyclesPerStage: 5 },
    listening: { defaultOn: false },
    codex: { copyMode: "no-daemon" }
  };
}

/** The closed thread t1: a summary titled Alfa, a chat without a heading, and one linked artifact. */
export async function writeClosedThread(info: WorkspaceInfo): Promise<void> {
  await writeFileAt(
    marcFile(info, "threads/t1/SUMMARY.md"),
    summary("t1", "Alfa")
  );
  await writeFileAt(
    marcFile(info, "threads/t1/CHAT.md"),
    chatMessage("m1", "artifacts/plano.md")
  );
  await writeArtifact(info, "t1", "plano.md", "# Plano\n\nPasso um.\n");
}

/** The fields that status and reconcile compare, in the order readers return them. */
export function fingerprintsOf(
  sources: readonly Pick<
    SourceFingerprint,
    "sourceType" | "threadId" | "sourcePath" | "authority" | "sha256"
  >[]
): SourceFingerprint[] {
  return sources.map((source) => ({
    sourceType: source.sourceType,
    threadId: source.threadId,
    sourcePath: source.sourcePath,
    authority: source.authority,
    sha256: source.sha256
  }));
}

/** One status read of the fingerprints, with the default settings and every layer. */
export function readStatus(
  info: WorkspaceInfo,
  cache: WorkspaceFileCache,
  port: MemoryFilePort
): Promise<SourceFingerprint[]> {
  return readSourceFingerprints(info, settingsFor([]), ALL_LAYERS, cache, port);
}

/** The fingerprints of the rebuild's sources, read from the files now. */
export async function rebuildFingerprints(
  info: WorkspaceInfo
): Promise<SourceFingerprint[]> {
  return fingerprintsOf(
    await readIndexedSources(info, settingsFor([]), ALL_LAYERS)
  );
}

export async function removeWorkspace(info: WorkspaceInfo): Promise<void> {
  await fs.rm(info.rootPath, { recursive: true, force: true });
}
