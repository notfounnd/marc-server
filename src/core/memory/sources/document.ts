import fs from "node:fs/promises";
import path from "node:path";
import { safeJoin } from "../../paths.js";
import type {
  WorkspaceDocumentSource,
  WorkspaceInfo,
  WorkspaceSettings
} from "../../types.js";
import { sectionChunks } from "./chunks.js";
import type { MemoryAuthority, MemorySource } from "./contract.js";
import {
  FileSession,
  type MemoryFilePort,
  type SourceFile
} from "./file-session.js";
import { rootRelativePath } from "./files.js";
import { memorySourcesOf, type SourceIdentity } from "./identity.js";
import { sectionsOrOverview } from "./sections.js";

const DOCUMENT_AUTHORITIES: Record<
  WorkspaceDocumentSource["authority"],
  MemoryAuthority
> = {
  normative: "rule",
  reference: "document"
};
const MAX_DIRECTORY_DEPTH = 4;
const MAX_FILES_PER_SOURCE = 200;
const DOCUMENT_LEVELS = [2];
const SKIPPED_NAMES = new Set([".marc", "node_modules"]);

type DocumentEntry = {
  file: SourceFile;
  title: string;
  authority: MemoryAuthority;
};

// Documents configured in settings.memory.documentSources. Links are never
// followed, and a source that is missing or unreadable yields nothing.
export async function documentIdentities(
  info: WorkspaceInfo,
  settings: WorkspaceSettings,
  session: FileSession
): Promise<SourceIdentity[]> {
  const groups = await Promise.all(
    settings.memory.documentSources.map((entry) =>
      documentEntriesOf(info, session, entry)
    )
  );
  const byPath = new Map<string, DocumentEntry>();
  for (const document of groups.flat()) {
    const key = rootRelativePath(info, document.file.path);
    if (!byPath.has(key)) byPath.set(key, document);
  }
  return [...byPath.values()].map((document) =>
    documentIdentity(info, document)
  );
}

export async function readDocumentSources(
  info: WorkspaceInfo,
  settings: WorkspaceSettings,
  port?: MemoryFilePort
): Promise<MemorySource[]> {
  const session = new FileSession(info.rootPath, port);
  return memorySourcesOf(await documentIdentities(info, settings, session));
}

async function documentEntriesOf(
  info: WorkspaceInfo,
  session: FileSession,
  entry: WorkspaceDocumentSource
): Promise<DocumentEntry[]> {
  const root = resolveRoot(info, entry.path);
  if (!root) return [];
  const stats = await fs.lstat(root).catch(() => undefined);
  if (!stats || stats.isSymbolicLink()) return [];
  const authority = DOCUMENT_AUTHORITIES[entry.authority];
  if (stats.isFile())
    return entriesOf(session, [root].filter(isMarkdown), authority);
  if (!stats.isDirectory()) return [];
  const paths = (await markdownPaths(root, 1))
    .sort()
    .slice(0, MAX_FILES_PER_SOURCE);
  return entriesOf(session, paths, authority);
}

async function entriesOf(
  session: FileSession,
  filePaths: readonly string[],
  authority: MemoryAuthority
): Promise<DocumentEntry[]> {
  const entries = await Promise.all(
    filePaths.map((filePath) => entryOf(session, filePath, authority))
  );
  return entries.filter((entry): entry is DocumentEntry => entry !== undefined);
}

async function entryOf(
  session: FileSession,
  filePath: string,
  authority: MemoryAuthority
): Promise<DocumentEntry | undefined> {
  const file = await session.file(filePath);
  const facts = await file?.facts("document", documentFactsOf);
  if (!file || !facts) return undefined;
  return {
    file,
    title: facts.heading ?? path.basename(file.path),
    authority
  };
}

function isMarkdown(filePath: string): boolean {
  return filePath.endsWith(".md");
}

function resolveRoot(
  info: WorkspaceInfo,
  relativePath: string
): string | undefined {
  try {
    return safeJoin(info.rootPath, relativePath);
  } catch {
    return undefined;
  }
}

// Markdown files at most MAX_DIRECTORY_DEPTH path segments below the source.
async function markdownPaths(
  directory: string,
  depth: number
): Promise<string[]> {
  const entries = await fs
    .readdir(directory, { withFileTypes: true })
    .catch(() => []);
  const nested = await Promise.all(
    entries.map((entry) =>
      entryMarkdownPaths(path.join(directory, entry.name), entry, depth)
    )
  );
  return nested.flat();
}

async function entryMarkdownPaths(
  entryPath: string,
  entry: {
    name: string;
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
  },
  depth: number
): Promise<string[]> {
  if (entry.isSymbolicLink() || SKIPPED_NAMES.has(entry.name)) return [];
  if (entry.isFile()) return entryPath.endsWith(".md") ? [entryPath] : [];
  if (!entry.isDirectory() || depth >= MAX_DIRECTORY_DEPTH) return [];
  return markdownPaths(entryPath, depth + 1);
}

function documentIdentity(
  info: WorkspaceInfo,
  document: DocumentEntry
): SourceIdentity {
  const { file, title, authority } = document;
  const sourcePath = rootRelativePath(info, file.path);
  const threadId = `@document/${sourcePath}`;
  return {
    sourceType: "document",
    threadId,
    title,
    summaryPath: file.path,
    relativeSummaryPath: sourcePath,
    reference: sourcePath,
    sourcePath,
    authority,
    hashTitle: title,
    file,
    chunks: (markdown) =>
      sectionChunks(
        `${threadId}:source`,
        sectionsOrOverview(markdown, DOCUMENT_LEVELS)
      )
  };
}

function documentFactsOf(markdown: string): { heading: string | undefined } {
  return { heading: headingTitle(markdown) };
}

function headingTitle(markdown: string): string | undefined {
  return /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim() || undefined;
}
