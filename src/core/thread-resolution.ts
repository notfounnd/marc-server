import fs from "node:fs/promises";
import path from "node:path";
import { OperationError } from "./operation-error.js";

// Moved from src/mcp/thread-resolution.ts so memory_deep can resolve a thread in the core.
// The MCP module re-exports these names, so existing imports keep working.

export type ThreadResolutionErrorCode =
  | "thread_not_found"
  | "ambiguous_thread_id"
  | "invalid_thread_id";

export type ThreadResolutionError = {
  code: ThreadResolutionErrorCode;
  message: string;
  details?: { candidates: string[] };
};

export type ThreadResolution =
  | { ok: true; threadId: string }
  | { ok: false; error: ThreadResolutionError };

type ThreadFileMetadata = Pick<
  Awaited<ReturnType<typeof fs.lstat>>,
  "isDirectory" | "isFile"
>;

export type ThreadResolutionFileSystem = {
  lstat(targetPath: string): Promise<ThreadFileMetadata>;
  readdir(directoryPath: string): Promise<string[]>;
};

const HEX_SUFFIX_PATTERN = /^[0-9a-f]{8}$/i;
const nodeThreadResolutionFileSystem: ThreadResolutionFileSystem = {
  lstat: (targetPath) => fs.lstat(targetPath),
  readdir: (directoryPath) => fs.readdir(directoryPath)
};

export async function resolveThreadId(
  workspaceRoot: string,
  reference: string,
  fileSystem: ThreadResolutionFileSystem = nodeThreadResolutionFileSystem
): Promise<ThreadResolution> {
  const requestedId = threadIdOf(reference);
  if (requestedId === undefined) return invalidReference();
  if (hasPathTraversal(requestedId)) {
    return {
      ok: false,
      error: {
        code: "invalid_thread_id",
        message:
          "Thread ID must not contain path separators or traversal segments."
      }
    };
  }

  const threads = await readThreadEntries(workspaceRoot, fileSystem);
  if (!threads) return threadNotFound();
  if (await isExactEligibleThread(threads, requestedId, fileSystem)) {
    return { ok: true, threadId: requestedId };
  }
  if (!HEX_SUFFIX_PATTERN.test(requestedId)) return threadNotFound();

  const suffix = requestedId.toLowerCase();
  const candidateNames = threads.entries.filter((threadId) =>
    hasSuffix(threadId, suffix)
  );
  const checkedCandidates = await Promise.all(
    candidateNames.map(async (threadId) =>
      (await isEligibleThread(threads.threadsPath, threadId, fileSystem))
        ? threadId
        : undefined
    )
  );
  const candidates = checkedCandidates
    .filter((threadId): threadId is string => threadId !== undefined)
    .sort();
  if (candidates.length === 1) {
    return { ok: true, threadId: candidates[0] };
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      error: {
        code: "ambiguous_thread_id",
        message: "Thread ID suffix matches multiple threads.",
        details: { candidates }
      }
    };
  }

  return threadNotFound();
}

const MARC_REFERENCE_PREFIX = "marc://";

/**
 * The one normalization of a thread reference, before any control on the id it names. Four forms are thread references:
 * `marc://$<id>` (the form a turn prompt gives), `$<id>`, the full id and the hexadecimal suffix. Any other `marc://`
 * reference names another kind of object, so it is refused, and so is an empty id. Separators and traversal are checked
 * on the id this returns, so a reference cannot smuggle them past the id controls.
 */
function threadIdOf(reference: string): string | undefined {
  if (!reference.startsWith(MARC_REFERENCE_PREFIX))
    return stripDollar(reference);
  const target = reference.slice(MARC_REFERENCE_PREFIX.length);
  if (!target.startsWith("$")) return undefined;
  return stripDollar(target);
}

function stripDollar(text: string): string | undefined {
  const id = text.startsWith("$") ? text.slice(1) : text;
  if (id.length === 0) return undefined;
  return id;
}

function invalidReference(): ThreadResolution {
  return {
    ok: false,
    error: {
      code: "invalid_thread_id",
      message:
        "Thread reference must be a thread ID, a suffix, or marc://$<id> for a thread."
    }
  };
}

/**
 * The write rule for a thread ID: it must name one eligible thread folder with its exact case, and
 * links are refused as the reads refuse them. A suffix reads a thread but never writes one, so a
 * suffix is refused with its requirement. Path syntax is refused as an invalid ID.
 */
export async function assertFullThreadId(
  workspaceRoot: string,
  threadId: string
): Promise<void> {
  if (hasPathTraversal(threadId)) {
    throw new OperationError("invalid_thread_id", "The thread ID is invalid.");
  }
  if (await exactThreadFolder(workspaceRoot, threadId)) return;
  throw unwritableThreadError(threadId);
}

/**
 * The folder of one exact, eligible thread, or undefined. Reads and writes share this rule: the name
 * must match the ID with its case, the folder must be a real directory, and its CHAT.md a regular file.
 * Path syntax and links never match. It takes no lock and writes nothing.
 */
export async function exactThreadFolder(
  workspaceRoot: string,
  threadId: string
): Promise<string | undefined> {
  if (hasPathTraversal(threadId)) return undefined;
  const threads = await readThreadEntries(
    workspaceRoot,
    nodeThreadResolutionFileSystem
  );
  if (!threads) return undefined;
  const eligible = await isExactEligibleThread(
    threads,
    threadId,
    nodeThreadResolutionFileSystem
  );
  if (!eligible) return undefined;
  return path.join(threads.threadsPath, threadId);
}

function unwritableThreadError(threadId: string): OperationError {
  if (HEX_SUFFIX_PATTERN.test(threadId)) {
    return new OperationError(
      "thread_not_found",
      "Writes need the full thread ID.",
      { requirement: "full_thread_id" }
    );
  }
  return new OperationError("thread_not_found", "The thread was not found.");
}

function hasPathTraversal(threadId: string): boolean {
  return (
    threadId === "." ||
    threadId === ".." ||
    threadId.includes("/") ||
    threadId.includes("\\")
  );
}

async function readThreadEntries(
  workspaceRoot: string,
  fileSystem: ThreadResolutionFileSystem
): Promise<{ threadsPath: string; entries: string[] } | undefined> {
  const marcPath = path.join(workspaceRoot, ".marc");
  const threadsPath = path.join(marcPath, "threads");
  if (!(await isRegularDirectory(marcPath, fileSystem))) return undefined;
  if (!(await isRegularDirectory(threadsPath, fileSystem))) return undefined;
  return { threadsPath, entries: await fileSystem.readdir(threadsPath) };
}

async function isEligibleThread(
  threadsPath: string,
  threadId: string,
  fileSystem: ThreadResolutionFileSystem
): Promise<boolean> {
  const threadPath = path.join(threadsPath, threadId);
  if (!(await isRegularDirectory(threadPath, fileSystem))) return false;
  const chatStat = await lstatIfPresent(
    path.join(threadPath, "CHAT.md"),
    fileSystem
  );
  return chatStat?.isFile() === true;
}

async function isExactEligibleThread(
  threads: { threadsPath: string; entries: string[] },
  threadId: string,
  fileSystem: ThreadResolutionFileSystem
): Promise<boolean> {
  if (!threads.entries.includes(threadId)) return false;
  return isEligibleThread(threads.threadsPath, threadId, fileSystem);
}

function hasSuffix(threadId: string, suffix: string): boolean {
  const separatorIndex = threadId.lastIndexOf("-");
  return (
    separatorIndex !== -1 &&
    threadId.slice(separatorIndex + 1).toLowerCase() === suffix
  );
}

async function isRegularDirectory(
  directoryPath: string,
  fileSystem: ThreadResolutionFileSystem
): Promise<boolean> {
  const stat = await lstatIfPresent(directoryPath, fileSystem);
  return stat?.isDirectory() === true;
}

async function lstatIfPresent(
  targetPath: string,
  fileSystem: ThreadResolutionFileSystem
): Promise<ThreadFileMetadata | undefined> {
  try {
    return await fileSystem.lstat(targetPath);
  } catch (error) {
    if (!isMissingPath(error)) throw error;
    return undefined;
  }
}

function isMissingPath(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

function threadNotFound(): ThreadResolution {
  return {
    ok: false,
    error: { code: "thread_not_found", message: "Thread not found." }
  };
}
