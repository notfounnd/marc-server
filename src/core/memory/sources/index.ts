import type { WorkspaceInfo, WorkspaceSettings } from "../../types.js";
import { artifactIdentities } from "./artifact.js";
import { chatIdentities } from "./chat.js";
import {
  MEMORY_SOURCE_LAYERS,
  type MemoryLayer,
  type MemorySource,
  type MemorySourceType,
  type SourceFingerprint
} from "./contract.js";
import type { WorkspaceFileCache } from "./file-cache.js";
import { FileSession, type MemoryFilePort } from "./file-session.js";
import { documentIdentities } from "./document.js";
import {
  fingerprintOf,
  memorySourcesOf,
  type SourceIdentity
} from "./identity.js";
import { rulesIdentities } from "./rules.js";
import { summaryIdentities } from "./summary.js";
import { resolveClosedThreads, type ClosedThread } from "./threads.js";

export const INDEXED_LAYERS: readonly MemoryLayer[] = [0, 1, 2];

/** What a source reader may use. The closed threads are listed at most once per read, and only when a reader asks. */
type SourceContext = {
  info: WorkspaceInfo;
  settings: WorkspaceSettings;
  session: FileSession;
  closedThreads: () => Promise<ClosedThread[]>;
};

type SourceReader = (
  context: SourceContext
) => SourceIdentity[] | Promise<SourceIdentity[]>;

// One reader per source type. A new type does not compile until it has a reader.
const SOURCE_READERS: Record<MemorySourceType, SourceReader> = {
  summary: async (context) =>
    summaryIdentities(context.info, await context.closedThreads()),
  artifact: async (context) =>
    artifactIdentities(
      context.info,
      context.session,
      await context.closedThreads()
    ),
  rules: (context) => rulesIdentities(context.info, context.session),
  document: (context) =>
    documentIdentities(context.info, context.settings, context.session),
  chat: async (context) =>
    chatIdentities(context.info, await context.closedThreads())
};

// The fixed order of the groups in every result.
const SOURCE_TYPE_ORDER: readonly MemorySourceType[] = [
  "summary",
  "artifact",
  "rules",
  "document",
  "chat"
];

/**
 * Every source of the requested layers, resolved from the files once. The
 * groups keep the fixed type order, each sorted by sourcePath.
 */
export async function resolveSourceIdentities(
  info: WorkspaceInfo,
  settings: WorkspaceSettings,
  layers: readonly MemoryLayer[],
  session: FileSession
): Promise<SourceIdentity[]> {
  const context: SourceContext = {
    info,
    settings,
    session,
    closedThreads: memoized(() => resolveClosedThreads(info, session))
  };
  const wanted = SOURCE_TYPE_ORDER.filter((type) =>
    layers.includes(MEMORY_SOURCE_LAYERS[type])
  );
  const groups = await Promise.all(
    wanted.map((type) => SOURCE_READERS[type](context))
  );
  return groups.flatMap((group) =>
    [...group].sort((left, right) =>
      left.sourcePath.localeCompare(right.sourcePath)
    )
  );
}

function memoized<T>(compute: () => Promise<T>): () => Promise<T> {
  let known: Promise<T> | undefined;
  return () => {
    known ??= compute();
    return known;
  };
}

/** The rebuild's sources: every file's content is read and chunked. No cache is used. */
export async function readIndexedSources(
  info: WorkspaceInfo,
  settings: WorkspaceSettings,
  layers: readonly MemoryLayer[] = INDEXED_LAYERS,
  port?: MemoryFilePort
): Promise<MemorySource[]> {
  const session = new FileSession(info.rootPath, port);
  const identities = await resolveSourceIdentities(
    info,
    settings,
    layers,
    session
  );
  return memorySourcesOf(identities);
}

/**
 * The status fingerprints of the same sources as readIndexedSources. A hash is
 * served from the cache for a settled file that did not change, and the cache
 * drops the entries of files this read did not see.
 */
export async function readSourceFingerprints(
  info: WorkspaceInfo,
  settings: WorkspaceSettings,
  layers: readonly MemoryLayer[],
  cache: WorkspaceFileCache,
  port?: MemoryFilePort
): Promise<SourceFingerprint[]> {
  const session = new FileSession(info.rootPath, port, cache);
  const identities = await resolveSourceIdentities(
    info,
    settings,
    layers,
    session
  );
  const fingerprints = await Promise.all(identities.map(fingerprintOf));
  cache.retain(session.presentPaths());
  return fingerprints.filter(
    (fingerprint): fingerprint is SourceFingerprint => fingerprint !== undefined
  );
}
