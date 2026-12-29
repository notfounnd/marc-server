import { ThreadIndexReconciler, publicThreads } from "./thread-index.js";
import type {
  ThreadIndexHealth,
  ThreadIndexSnapshot,
  ThreadIndexStore,
  ThreadInfo,
  ThreadListOptions
} from "./types.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class BackgroundThreadIndexReconciler {
  private rebuildPromise?: Promise<ThreadIndexSnapshot>;
  private lastError: string | null = null;
  private lastRebuildAt?: string;

  constructor(
    private readonly threadsRoot: string,
    private readonly store: ThreadIndexStore
  ) {}

  async list(options: ThreadListOptions = {}): Promise<ThreadInfo[]> {
    const snapshot = await this.store.load();
    if (!snapshot) {
      return publicThreads(await this.rebuild(), options);
    }

    return publicThreads(snapshot, options);
  }

  async rebuild(): Promise<ThreadIndexSnapshot> {
    if (this.rebuildPromise) return this.rebuildPromise;

    const reconciler = new ThreadIndexReconciler(this.threadsRoot, this.store);
    this.rebuildPromise = reconciler
      .reconcile()
      .then((snapshot) => {
        this.lastError = null;
        this.lastRebuildAt = snapshot.updatedAt;
        return snapshot;
      })
      .catch((error: unknown) => {
        this.lastError = errorMessage(error);
        throw error;
      })
      .finally(() => {
        this.rebuildPromise = undefined;
      });

    return this.rebuildPromise;
  }

  async health(): Promise<ThreadIndexHealth> {
    const snapshot = await this.store.load();

    if (this.rebuildPromise) {
      return {
        status: "rebuilding",
        rebuilding: true,
        lastRebuildAt: this.lastRebuildAt ?? snapshot?.updatedAt,
        lastError: this.lastError,
        threadCount: snapshot?.threads.length ?? 0
      };
    }

    if (this.lastError) {
      return {
        status: snapshot ? "degraded" : "unavailable",
        rebuilding: false,
        lastRebuildAt: this.lastRebuildAt ?? snapshot?.updatedAt,
        lastError: this.lastError,
        threadCount: snapshot?.threads.length ?? 0
      };
    }

    return {
      status: snapshot ? "ready" : "unavailable",
      rebuilding: false,
      lastRebuildAt: this.lastRebuildAt ?? snapshot?.updatedAt,
      lastError: null,
      threadCount: snapshot?.threads.length ?? 0
    };
  }
}
