import fs from "node:fs/promises";
import path from "node:path";
import { OperationError } from "./operation-error.js";
import { exactThreadFolder } from "./thread-resolution.js";
import {
  tryWithWorkspaceWriteLock,
  withWorkspaceWriteLock,
  writeFileAtomically
} from "./write-coordination.js";
import type {
  ThreadIndexEntry,
  ThreadIndexSnapshot,
  ThreadIndexStore,
  ThreadInfo,
  ThreadListOptions,
  ThreadListStatus
} from "./types.js";

const INDEX_VERSION = 1;
const saveQueues = new Map<string, Promise<void>>();

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readTextIfExists(filePath: string): Promise<string> {
  return (await exists(filePath)) ? fs.readFile(filePath, "utf8") : "";
}

function parseClosedAt(summary: string, summaryMtime: Date): string {
  return (
    /^Closed:\s+`?([^`\n]+)`?$/m.exec(summary)?.[1]?.trim() ||
    summaryMtime.toISOString()
  );
}

function sortThreads(
  threads: ThreadInfo[],
  status: ThreadListStatus
): ThreadInfo[] {
  const byCreatedDesc = (a: ThreadInfo, b: ThreadInfo) =>
    b.createdAt.localeCompare(a.createdAt);
  const byClosedDesc = (a: ThreadInfo, b: ThreadInfo) =>
    (b.closedAt ?? "").localeCompare(a.closedAt ?? "");
  const byStatusThenDate = (a: ThreadInfo, b: ThreadInfo) => {
    const statusOrder =
      a.status === b.status ? 0 : a.status === "open" ? -1 : 1;
    if (statusOrder !== 0) return statusOrder;
    return a.status === "open" ? byCreatedDesc(a, b) : byClosedDesc(a, b);
  };

  if (status === "closed") {
    return threads.sort(byClosedDesc);
  }

  if (status === "all") {
    return threads.sort(byStatusThenDate);
  }

  return threads.sort(byCreatedDesc);
}

function toThreadInfo(entry: ThreadIndexEntry): ThreadInfo {
  const {
    chatMtimeMs: _chatMtimeMs,
    summaryMtimeMs: _summaryMtimeMs,
    ...thread
  } = entry;
  return thread;
}

export function publicThreads(
  snapshot: ThreadIndexSnapshot,
  options: ThreadListOptions = {}
): ThreadInfo[] {
  const status = options.status ?? "open";
  const threads = snapshot.threads
    .filter((thread) => status === "all" || thread.status === status)
    .map(toThreadInfo);

  return sortThreads(threads, status);
}

export class JsonThreadIndexStore implements ThreadIndexStore {
  constructor(private readonly indexPath: string) {}

  async load(): Promise<ThreadIndexSnapshot | undefined> {
    try {
      const parsed = JSON.parse(
        await fs.readFile(this.indexPath, "utf8")
      ) as ThreadIndexSnapshot;
      if (parsed.version !== INDEX_VERSION || !Array.isArray(parsed.threads))
        return undefined;
      return parsed;
    } catch {
      return undefined;
    }
  }

  async save(snapshot: ThreadIndexSnapshot): Promise<void> {
    const previous = saveQueues.get(this.indexPath) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.writeSnapshot(snapshot))
      .finally(() => {
        if (saveQueues.get(this.indexPath) === next) {
          saveQueues.delete(this.indexPath);
        }
      });

    saveQueues.set(this.indexPath, next);
    await next;
  }

  private async writeSnapshot(snapshot: ThreadIndexSnapshot): Promise<void> {
    await writeFileAtomically(this.indexPath, JSON.stringify(snapshot));
  }

  async clear(): Promise<void> {
    await fs.rm(this.indexPath, { force: true });
  }
}

async function readEntry(
  id: string,
  threadPath: string,
  chatPath: string,
  chatMtimeMs: number,
  summaryPath: string,
  summaryStat?: { mtime: Date; mtimeMs: number }
): Promise<ThreadIndexEntry> {
  const markdown = await readTextIfExists(chatPath);
  const title = /^#\s+(.+)$/m.exec(markdown)?.[1] ?? id;
  const createdAt = /^Created:\s+`(.+)`$/m.exec(markdown)?.[1] ?? "";

  if (summaryStat) {
    const summary = await readTextIfExists(summaryPath);
    return {
      id,
      title,
      path: threadPath,
      createdAt,
      status: "closed",
      closedAt: parseClosedAt(summary, summaryStat.mtime),
      summaryPath,
      chatMtimeMs,
      summaryMtimeMs: summaryStat.mtimeMs
    };
  }

  return {
    id,
    title,
    path: threadPath,
    createdAt,
    status: "open",
    chatMtimeMs
  };
}

export function isMissingPath(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

/**
 * The info of one thread whose folder an exact, eligible check matched. It reads that folder with no lock
 * and writes no index, so a single-thread read never waits for the index lock. Undefined when the folder
 * is gone by the time it is read: a missing thread, not a failure.
 */
export async function readThreadInfoInFolder(
  workspaceRoot: string,
  threadId: string
): Promise<ThreadInfo | undefined> {
  const threadPath = await exactThreadFolder(workspaceRoot, threadId);
  if (!threadPath) return undefined;
  const chatPath = path.join(threadPath, "CHAT.md");
  const summaryPath = path.join(threadPath, "SUMMARY.md");
  try {
    const chatStat = await fs.stat(chatPath);
    const summaryStat = await fs.stat(summaryPath).catch(() => undefined);
    const entry = await readEntry(
      threadId,
      threadPath,
      chatPath,
      chatStat.mtimeMs,
      summaryPath,
      summaryStat
    );
    return toThreadInfo(entry);
  } catch (error) {
    if (isMissingPath(error)) return undefined;
    throw error;
  }
}

/** The CHAT.md of a thread matched a moment ago. A folder removed since then is a missing thread, not a failure. */
export async function readChatInFolder(threadPath: string): Promise<string> {
  try {
    return await fs.readFile(path.join(threadPath, "CHAT.md"), "utf8");
  } catch (error) {
    if (isMissingPath(error)) {
      throw new OperationError("thread_not_found", "The thread was not found.");
    }
    throw error;
  }
}

export class ThreadIndexReconciler {
  constructor(
    private readonly threadsRoot: string,
    private readonly store: ThreadIndexStore
  ) {}

  /**
   * Lists threads. It tries the index lock once. When another process holds it, the list is built from the
   * thread folders with the same filters and order, and the index file is left as it is.
   */
  async list(options: ThreadListOptions = {}): Promise<ThreadInfo[]> {
    const attempt = await tryWithWorkspaceWriteLock(
      path.dirname(this.threadsRoot),
      "thread-index",
      () => this.reconcileUnlocked()
    );
    if (attempt.acquired) return publicThreads(attempt.value, options);
    return publicThreads(await this.scan(), options);
  }

  async reconcile(): Promise<ThreadIndexSnapshot> {
    return withWorkspaceWriteLock(
      path.dirname(this.threadsRoot),
      "thread-index",
      () => this.reconcileUnlocked()
    );
  }

  private async reconcileUnlocked(): Promise<ThreadIndexSnapshot> {
    const snapshot = await this.scan();
    await this.store.save(snapshot);
    return snapshot;
  }

  /** Builds the snapshot from the thread folders, reusing stored entries whose files did not change. Writes nothing. */
  private async scan(): Promise<ThreadIndexSnapshot> {
    const previous = await this.store.load();
    const previousById = new Map(
      (previous?.threads ?? []).map((thread) => [thread.id, thread])
    );
    const entries = await fs.readdir(this.threadsRoot, { withFileTypes: true });
    const nextThreads: ThreadIndexEntry[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const threadPath = path.join(this.threadsRoot, entry.name);
      const chatPath = path.join(threadPath, "CHAT.md");
      const summaryPath = path.join(threadPath, "SUMMARY.md");

      const chatStat = await fs.stat(chatPath).catch(() => undefined);
      if (!chatStat) continue;

      const summaryStat = await fs.stat(summaryPath).catch(() => undefined);
      const previousEntry = previousById.get(entry.name);
      if (
        previousEntry &&
        previousEntry.chatMtimeMs === chatStat.mtimeMs &&
        previousEntry.summaryMtimeMs === summaryStat?.mtimeMs
      ) {
        nextThreads.push(previousEntry);
        continue;
      }

      nextThreads.push(
        await readEntry(
          entry.name,
          threadPath,
          chatPath,
          chatStat.mtimeMs,
          summaryPath,
          summaryStat
        )
      );
    }

    const snapshot: ThreadIndexSnapshot = {
      version: INDEX_VERSION,
      updatedAt: new Date().toISOString(),
      threads: nextThreads
    };
    return snapshot;
  }
}

export function threadIndexPath(marcPath: string): string {
  return path.join(marcPath, "cache", "thread-index.json");
}
