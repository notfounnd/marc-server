import type { WorkspaceInfo } from "../types.js";
import { readMemoryMaintenance } from "./maintenance.js";
import { LanceDbMemoryVectorStore, readMemoryManifest } from "./store.js";
import { readWorkspaceSettingsInWorkspace } from "./settings.js";
import {
  buildMemoryStatus,
  compareMemoryManifestSources,
  memoryProvidersMatch
} from "./status.js";
import { fileCacheFor } from "./sources/file-cache.js";
import { INDEXED_LAYERS, readSourceFingerprints } from "./sources/index.js";
import type {
  MemoryOperationOptions,
  MemoryStatus,
  MemoryVectorStore
} from "./types.js";

// Status compares source fingerprints. A hash is served from the file cache when
// the file did not change, and the status never rebuilds or writes anything.
export async function readMemoryStatusInWorkspace(
  info: WorkspaceInfo,
  options: MemoryOperationOptions
): Promise<MemoryStatus> {
  const store = memoryStore(options.store);
  const provider = options.provider;
  const [
    manifest,
    settings,
    retrieverPrepared,
    rerankerPrepared,
    interpreterPrepared,
    maintenance
  ] = await Promise.all([
    readMemoryManifest(info),
    readWorkspaceSettingsInWorkspace(info),
    provider.isPrepared(),
    options.reranker.isPrepared(),
    interpreterIsPrepared(options.interpreter),
    readMemoryMaintenance(info)
  ]);
  const sources = await readSourceFingerprints(
    info,
    settings,
    options.indexedLayers ?? INDEXED_LAYERS,
    fileCacheFor(info)
  );
  const storeExists =
    manifest?.records.length === 0 ||
    (await store.exists(info, manifest?.generation));
  const models = {
    interpreterPrepared,
    maintenance,
    rerankerPrepared,
    retrieverPrepared
  };
  if (!retrieverPrepared)
    return buildMemoryStatus("model_missing", sources, manifest, models);
  if (!manifest || !storeExists)
    return buildMemoryStatus("missing", sources, manifest, models);
  if (!memoryProvidersMatch(manifest, provider)) {
    return buildMemoryStatus("incompatible", sources, manifest, models);
  }

  const stale = compareMemoryManifestSources(manifest, sources);
  if (stale.stale) {
    return {
      ...buildMemoryStatus("stale", sources, manifest, models),
      missingSummaryIds: stale.missingSummaryIds,
      staleSummaryIds: stale.staleSummaryIds,
      extraSummaryIds: stale.extraSummaryIds
    };
  }

  return buildMemoryStatus("ready", sources, manifest, models);
}

function memoryStore(store?: MemoryVectorStore): MemoryVectorStore {
  return store ?? new LanceDbMemoryVectorStore();
}

async function interpreterIsPrepared(
  interpreter: MemoryOperationOptions["interpreter"]
): Promise<boolean> {
  if (!interpreter) return true;
  return interpreter.isPrepared();
}
