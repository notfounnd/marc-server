import type {
  MemoryAuthority,
  MemoryChunk,
  MemorySource,
  MemorySourceType,
  SourceFingerprint
} from "./contract.js";
import { sha256Hex, sourceHash } from "./files.js";
import type { SourceFile } from "./file-session.js";

/**
 * One source as the resolve functions name it: its file, authority, and hash
 * title. Each source type's resolve function is the only place that builds one,
 * so selection, authority, and titles have a single rule for status and rebuild.
 */
export type SourceIdentity = {
  sourceType: MemorySourceType;
  threadId: string;
  title: string;
  closedAt?: string;
  summaryPath: string;
  relativeSummaryPath: string;
  reference: string;
  sourcePath: string;
  authority: MemoryAuthority;
  /** The second argument of sourceHash. It is derived from the same facts as the title. */
  hashTitle: string;
  file: SourceFile;
  chunks: (markdown: string) => MemoryChunk[];
};

/** The full source for a rebuild: the content is read and the chunks are built. */
export async function memorySourceOf(
  identity: SourceIdentity
): Promise<MemorySource | undefined> {
  const bytes = await identity.file.bytes();
  if (!bytes) return undefined;
  const markdown = bytes.toString("utf8");
  return {
    sourceType: identity.sourceType,
    threadId: identity.threadId,
    title: identity.title,
    closedAt: identity.closedAt,
    summaryPath: identity.summaryPath,
    relativeSummaryPath: identity.relativeSummaryPath,
    reference: identity.reference,
    markdown,
    sourcePath: identity.sourcePath,
    sourceSha256: sha256Hex(bytes),
    sha256: sourceHash(markdown, identity.hashTitle),
    mtimeMs: identity.file.mtimeMs,
    authority: identity.authority,
    chunks: identity.chunks(markdown)
  };
}

/** The status fingerprint. The hash may come from the file cache. */
export async function fingerprintOf(
  identity: SourceIdentity
): Promise<SourceFingerprint | undefined> {
  const sha256 = await identity.file.digest(identity.hashTitle);
  if (sha256 === undefined) return undefined;
  return {
    sourceType: identity.sourceType,
    threadId: identity.threadId,
    sourcePath: identity.sourcePath,
    authority: identity.authority,
    sha256
  };
}

export async function memorySourcesOf(
  identities: readonly SourceIdentity[]
): Promise<MemorySource[]> {
  const sources = await Promise.all(identities.map(memorySourceOf));
  return sources.filter(
    (source): source is MemorySource => source !== undefined
  );
}
