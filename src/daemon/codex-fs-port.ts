/**
 * The file reads of the Codex resolver, on the real filesystem. It reads metadata, heads and small text files
 * of candidates and manifests. It never reads a Codex settings file, and it never runs anything.
 */

import { stat, readFile, open, realpath as realpathOf } from "node:fs/promises";
import type { CodexFiles } from "../core/codex-resolution.js";
import { pathOpsOf } from "../core/codex-resolution.js";
import type { ProjectScope } from "../core/codex-trust.js";

/** The largest text the resolver reads: a manifest, a script or a shim, never more. */
const MAX_TEXT_BYTES = 1024 * 1024;

export const NODE_CODEX_FS: CodexFiles = {
  stat: async (path) => {
    try {
      const info = await stat(path);
      return { isFile: info.isFile(), size: info.size, mtimeMs: info.mtimeMs };
    } catch {
      return undefined;
    }
  },
  realpath: async (path) => {
    try {
      return await realpathOf(path);
    } catch {
      return undefined;
    }
  },
  head: async (path, length) => readHead(path, length),
  text: async (path) => {
    const info = await NODE_CODEX_FS.stat(path);
    if (info === undefined || !info.isFile || info.size > MAX_TEXT_BYTES) {
      return undefined;
    }
    try {
      return await readFile(path, "utf8");
    } catch {
      return undefined;
    }
  }
};

async function readHead(
  path: string,
  length: number
): Promise<Uint8Array | undefined> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path, "r");
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } catch {
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * The project scope of a cwd: its Git root, found by the `.git` marker of the cwd or of an ancestor, and the
 * canonical spellings of the cwd and of the root. Codex's default root marker is `.git`.
 */
export async function projectScopeOf(
  cwd: string,
  files: CodexFiles,
  platform: string
): Promise<ProjectScope> {
  const repoRoot = await gitRootOf(cwd, files, platform);
  return {
    cwd,
    repoRoot,
    convention: platform === "win32" ? "windows" : "posix",
    canonicalCwd: await files.realpath(cwd),
    canonicalRoot:
      repoRoot === undefined ? undefined : await files.realpath(repoRoot)
  };
}

async function gitRootOf(
  cwd: string,
  files: CodexFiles,
  platform: string
): Promise<string | undefined> {
  const ops = pathOpsOf(platform);
  for (const dir of ancestorsOf(cwd, platform)) {
    const marker = await files.stat(ops.join(dir, ".git"));
    if (marker !== undefined) return dir;
  }
  return undefined;
}

/** The cwd first, then each ancestor up to the filesystem root. */
function ancestorsOf(cwd: string, platform: string): string[] {
  const ops = pathOpsOf(platform);
  const chain = [cwd];
  let current = cwd;
  let parent = ops.dirname(cwd);
  while (parent !== current) {
    chain.push(parent);
    current = parent;
    parent = ops.dirname(current);
  }
  return chain;
}
