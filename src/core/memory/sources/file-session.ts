import fs from "node:fs/promises";
import type { FileCacheEntry, WorkspaceFileCache } from "./file-cache.js";
import { isContainedIn, realPath, sourceHash } from "./files.js";

/** The lstat facts the source readers use. Times are bigint nanoseconds. */
export type FileStat = {
  isFile: boolean;
  isSymbolicLink: boolean;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
  ino: bigint;
};

/** The file-system boundary of the source readers: link facts, content, and the clock. */
export type MemoryFilePort = {
  lstat(filePath: string): Promise<FileStat | undefined>;
  readFile(filePath: string): Promise<Buffer | undefined>;
  now(): number;
};

export const nodeFilePort: MemoryFilePort = {
  lstat: async (filePath) => {
    const stats = await fs
      .lstat(filePath, { bigint: true })
      .catch(() => undefined);
    if (!stats) return undefined;
    return {
      isFile: stats.isFile(),
      isSymbolicLink: stats.isSymbolicLink(),
      size: stats.size,
      mtimeNs: stats.mtimeNs,
      ctimeNs: stats.ctimeNs,
      ino: stats.ino
    };
  },
  readFile: (filePath) => fs.readFile(filePath).catch(() => undefined),
  now: () => Date.now()
};

const SETTLE_MS = 2000;
const NS_PER_MS = 1_000_000n;
const NS_PER_SEC = 1_000_000_000n;

/**
 * A file is settled when its newest change, by mtime or ctime, is at least
 * two seconds old. A future time is not settled, so it is always read again.
 */
export function isSettled(stat: FileStat, nowMs: number): boolean {
  const newestNs = stat.mtimeNs > stat.ctimeNs ? stat.mtimeNs : stat.ctimeNs;
  return nowMs - Number(newestNs / NS_PER_MS) >= SETTLE_MS;
}

export function fileKeyOf(stat: FileStat): string {
  return [stat.size, stat.mtimeNs, stat.ctimeNs, stat.ino].join(":");
}

// Node's Stats.mtimeMs, computed from the same nanoseconds in the same order.
function mtimeMsOf(mtimeNs: bigint): number {
  return (
    Number(mtimeNs / NS_PER_SEC) * 1000 +
    Number(mtimeNs % NS_PER_SEC) / 1_000_000
  );
}

/**
 * One read of the source files. Each path is statted and containment-checked
 * once per session, and its content is read at most once. A cache, when given,
 * serves facts and hashes of settled files that did not change.
 */
export class FileSession {
  private readonly opened = new Map<string, Promise<SourceFile | undefined>>();
  private readonly present = new Set<string>();
  private realRootPath: Promise<string | undefined> | undefined;

  constructor(
    readonly rootPath: string,
    readonly port: MemoryFilePort = nodeFilePort,
    readonly cache?: WorkspaceFileCache
  ) {}

  /** The regular file at filePath, or undefined when it is missing, linked, outside the root, or not a file. */
  file(filePath: string): Promise<SourceFile | undefined> {
    const known = this.opened.get(filePath);
    if (known) return known;
    const next = this.open(filePath);
    this.opened.set(filePath, next);
    return next;
  }

  /** The paths of the regular files this session found inside the root. */
  presentPaths(): Set<string> {
    return new Set(this.present);
  }

  private async open(filePath: string): Promise<SourceFile | undefined> {
    const stat = await this.port.lstat(filePath);
    if (!stat?.isFile || stat.isSymbolicLink) return undefined;
    const realRoot = await this.resolvedRoot();
    if (!(await isContainedIn(realRoot, this.rootPath, filePath))) {
      return undefined;
    }
    this.present.add(filePath);
    return new SourceFile(this, filePath, stat, this.port.now());
  }

  // The real root is resolved once per read. Each file is still checked against it.
  private resolvedRoot(): Promise<string | undefined> {
    this.realRootPath ??= realPath(this.rootPath);
    return this.realRootPath;
  }
}

/** One file of a session: its facts and hashes, computed once and cached when settled. */
export class SourceFile {
  readonly key: string;
  readonly mtimeMs: number;
  readonly settled: boolean;
  private content: Promise<Buffer | undefined> | undefined;
  private consistent = false;
  private readonly memo = new Map<string, Promise<unknown>>();

  constructor(
    private readonly session: FileSession,
    readonly path: string,
    private readonly stat: FileStat,
    nowMs: number
  ) {
    this.key = fileKeyOf(stat);
    this.mtimeMs = mtimeMsOf(stat.mtimeNs);
    this.settled = isSettled(stat, nowMs);
  }

  /** The content, read at most once per session. */
  bytes(): Promise<Buffer | undefined> {
    this.content ??= this.readContent();
    return this.content;
  }

  /**
   * A value derived from the content. Undefined when the file cannot be read.
   * The value is cached per file key and kind, so it must depend only on the content.
   */
  facts<T>(
    kind: string,
    compute: (markdown: string) => T
  ): Promise<T | undefined> {
    return this.memoized(`facts:${kind}`, async () => {
      const cached = this.cachedEntry()?.facts;
      if (cached?.has(kind)) return cached.get(kind) as T;
      const bytes = await this.bytes();
      if (!bytes) return undefined;
      const value = compute(bytes.toString("utf8"));
      this.remember((entry) => entry.facts.set(kind, value));
      return value;
    });
  }

  /** The source hash of the content with hashTitle. Cached per file key and hash title. */
  digest(hashTitle: string): Promise<string | undefined> {
    return this.memoized(`digest:${hashTitle}`, async () => {
      const cached = this.cachedEntry()?.digests.get(hashTitle);
      if (cached !== undefined) return cached;
      const bytes = await this.bytes();
      if (!bytes) return undefined;
      const digest = sourceHash(bytes.toString("utf8"), hashTitle);
      this.remember((entry) => entry.digests.set(hashTitle, digest));
      return digest;
    });
  }

  private async readContent(): Promise<Buffer | undefined> {
    const bytes = await this.session.port.readFile(this.path);
    if (!bytes) return undefined;
    this.consistent = BigInt(bytes.length) === this.stat.size;
    return bytes;
  }

  private memoized<T>(key: string, compute: () => Promise<T>): Promise<T> {
    const known = this.memo.get(key);
    if (known) return known as Promise<T>;
    const next = compute();
    this.memo.set(key, next);
    return next;
  }

  private cachedEntry(): FileCacheEntry | undefined {
    if (!this.settled) return undefined;
    return this.session.cache?.entryFor(this.path, this.key);
  }

  // Stores only what was computed from content whose size matched its stat.
  private remember(write: (entry: FileCacheEntry) => void): void {
    if (!this.settled || !this.consistent) return;
    const cache = this.session.cache;
    if (!cache) return;
    write(cache.remember(this.path, this.key));
  }
}
