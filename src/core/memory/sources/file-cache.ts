import type { WorkspaceInfo } from "../../types.js";

export type FileCacheEntry = {
  key: string;
  facts: Map<string, unknown>;
  digests: Map<string, string>;
};

/**
 * Facts and hashes of settled files, kept in memory for one workspace. It holds
 * no bytes and no Markdown text. An entry is valid only for the file key it was
 * taken with, and the status read drops the entries of files it no longer sees.
 */
export class WorkspaceFileCache {
  private readonly entries = new Map<string, FileCacheEntry>();

  entryFor(filePath: string, key: string): FileCacheEntry | undefined {
    const entry = this.entries.get(filePath);
    return entry?.key === key ? entry : undefined;
  }

  remember(filePath: string, key: string): FileCacheEntry {
    const entry = this.entries.get(filePath);
    if (entry?.key === key) return entry;
    const fresh: FileCacheEntry = { key, facts: new Map(), digests: new Map() };
    this.entries.set(filePath, fresh);
    return fresh;
  }

  /** Drops every entry whose path the latest read did not see. */
  retain(seenPaths: ReadonlySet<string>): void {
    const stale = [...this.entries.keys()].filter(
      (filePath) => !seenPaths.has(filePath)
    );
    stale.forEach((filePath) => this.entries.delete(filePath));
  }

  paths(): string[] {
    return [...this.entries.keys()].sort();
  }
}

const caches = new Map<string, WorkspaceFileCache>();

/** The cache of one workspace in this process, keyed by its .marc folder. */
export function fileCacheFor(info: WorkspaceInfo): WorkspaceFileCache {
  const known = caches.get(info.marcPath);
  if (known) return known;
  const fresh = new WorkspaceFileCache();
  caches.set(info.marcPath, fresh);
  return fresh;
}
