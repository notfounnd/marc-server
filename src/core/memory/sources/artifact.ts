import fs from "node:fs/promises";
import path from "node:path";
import type { WorkspaceInfo } from "../../types.js";
import { sectionChunks } from "./chunks.js";
import { MEMORY_SOURCE_AUTHORITIES, type MemorySource } from "./contract.js";
import {
  FileSession,
  type MemoryFilePort,
  type SourceFile
} from "./file-session.js";
import { rootRelativePath, type RegularFile } from "./files.js";
import { memorySourcesOf, type SourceIdentity } from "./identity.js";
import { sectionsOrOverview } from "./sections.js";
import {
  ARTIFACTS_DIRECTORY,
  artifactMessageIdsOf,
  resolveClosedThreads,
  type ClosedThread
} from "./threads.js";

const ARTIFACT_LEVELS = [2];

// Top-level Markdown artifacts of closed threads. Open threads have no
// SUMMARY.md and are not listed by resolveClosedThreads.
export async function artifactIdentities(
  info: WorkspaceInfo,
  session: FileSession,
  threads: readonly ClosedThread[]
): Promise<SourceIdentity[]> {
  const groups = await Promise.all(
    threads.map((thread) => threadArtifactIdentities(info, session, thread))
  );
  return groups.flat();
}

export async function readArtifactSources(
  info: WorkspaceInfo,
  port?: MemoryFilePort
): Promise<MemorySource[]> {
  const session = new FileSession(info.rootPath, port);
  const threads = await resolveClosedThreads(info, session);
  return memorySourcesOf(await artifactIdentities(info, session, threads));
}

async function threadArtifactIdentities(
  info: WorkspaceInfo,
  session: FileSession,
  thread: ClosedThread
): Promise<SourceIdentity[]> {
  const directory = path.join(thread.threadPath, ARTIFACTS_DIRECTORY);
  const stats = await fs.lstat(directory).catch(() => undefined);
  if (!stats?.isDirectory() || stats.isSymbolicLink()) return [];
  const names = await markdownNames(directory);
  const opened = await Promise.all(
    names.map(async (name) => ({
      name,
      file: await session.file(path.join(directory, name))
    }))
  );
  return opened
    .filter(
      (item): item is { name: string; file: SourceFile } =>
        item.file !== undefined
    )
    .map((item) => artifactIdentity(info, thread, item.name, item.file));
}

async function markdownNames(directory: string): Promise<string[]> {
  const entries = await fs
    .readdir(directory, { withFileTypes: true })
    .catch(() => []);
  return entries
    .filter(
      (entry) =>
        entry.isFile() && !entry.isSymbolicLink() && entry.name.endsWith(".md")
    )
    .map((entry) => entry.name)
    .sort();
}

function artifactIdentity(
  info: WorkspaceInfo,
  thread: ClosedThread,
  fileName: string,
  file: SourceFile
): SourceIdentity {
  const title = `${thread.title} / ${fileName}`;
  const messageId = thread.artifactMessageIds.get(
    `${ARTIFACTS_DIRECTORY}/${fileName}`
  );
  return {
    sourceType: "artifact",
    threadId: thread.threadId,
    title,
    closedAt: thread.closedAt,
    summaryPath: thread.summaryPath,
    relativeSummaryPath: thread.relativeSummaryPath,
    reference: thread.reference,
    sourcePath: rootRelativePath(info, file.path),
    authority: MEMORY_SOURCE_AUTHORITIES.artifact,
    // The linking message is part of the source hash, so a changed link re-indexes the file.
    hashTitle: `${title}\0messageId=${messageId ?? ""}`,
    file,
    chunks: (markdown) =>
      sectionChunks(
        `${thread.threadId}:artifact:${fileName}:source`,
        sectionsOrOverview(markdown, ARTIFACT_LEVELS),
        { artifactFileName: fileName, messageId }
      )
  };
}

/**
 * The id of the first CHAT.md message whose artifacts list names the file. Undefined when no
 * message links it, or when the thread has no chat.
 */
export function artifactMessageId(
  chat: RegularFile | undefined,
  fileName: string
): string | undefined {
  if (chat === undefined) return undefined;
  return artifactMessageIdsOf(chat.bytes.toString("utf8")).get(
    `${ARTIFACTS_DIRECTORY}/${fileName}`
  );
}
