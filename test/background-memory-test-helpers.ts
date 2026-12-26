import { FakeEmbeddingProvider } from "./memory-test-helpers.js";
import type {
  MemoryLexicalSearchHit,
  MemoryVectorRecord,
  MemoryVectorRow,
  MemoryVectorStore
} from "../src/core/memory/types.js";
import type { WorkspaceInfo } from "../src/core/types.js";

export class Deferred {
  promise: Promise<void>;
  resolve!: () => void;

  constructor() {
    this.promise = new Promise((resolve) => {
      this.resolve = resolve;
    });
  }
}

export class PreparedProvider extends FakeEmbeddingProvider {
  constructor(
    private preparedState: boolean,
    private readonly gate?: Deferred
  ) {
    super();
  }

  isPrepared(): Promise<boolean> {
    return Promise.resolve(this.preparedState);
  }

  /** Settles when a preparation enters, so a test waits for that event rather than a count. */
  readonly entered = new Deferred();

  async prepare(): Promise<void> {
    this.prepareCalls += 1;
    this.entered.resolve();
    await this.gate?.promise;
    this.preparedState = true;
  }
}

export class GatedStore implements MemoryVectorStore {
  rebuildCalls = 0;
  readRowsCalls = 0;
  reconcileCalls = 0;
  /** Settles when a rebuild enters the store after the latest setGate, so a test waits for that event. */
  rebuildEntered = new Deferred();
  private readonly generations = new Map<string, MemoryVectorRow[]>();
  private latestGeneration?: string;
  private write: () => Promise<void> = async () => undefined;

  constructor(private gate?: Deferred) {}

  setGate(gate?: Deferred): void {
    this.gate = gate;
    this.rebuildEntered = new Deferred();
  }

  /** Every later write fails with this exact error. */
  setFailure(failure: Error): void {
    this.write = async () => {
      throw failure;
    };
  }

  exists(_info: WorkspaceInfo, generation?: string): Promise<boolean> {
    return Promise.resolve(this.rows(generation).length > 0);
  }

  listRecordIds(_info: WorkspaceInfo, generation?: string): Promise<string[]> {
    return Promise.resolve(
      this.rows(generation).map((record) => record.recordId)
    );
  }

  readRows(
    _info: WorkspaceInfo,
    generation?: string
  ): Promise<MemoryVectorRow[]> {
    this.readRowsCalls += 1;
    return Promise.resolve(this.rows(generation));
  }

  async rebuild(
    _info: WorkspaceInfo,
    records: MemoryVectorRecord[],
    vectors: number[][],
    generation = "legacy"
  ): Promise<void> {
    this.rebuildCalls += 1;
    this.rebuildEntered.resolve();
    await this.gate?.promise;
    await this.write();
    const rows = records.map((record, index) => ({
      ...record,
      vector: vectors[index] ?? []
    }));
    this.generations.set(generation, rows);
    this.latestGeneration = generation;
  }

  async reconcile(
    _info: WorkspaceInfo,
    rows: MemoryVectorRow[],
    removeRecordIds: string[]
  ): Promise<void> {
    this.reconcileCalls += 1;
    await this.gate?.promise;
    await this.write();
    const recordsById = new Map(
      this.rows().map((record) => [record.recordId, record])
    );
    for (const row of rows) recordsById.set(row.recordId, row);
    for (const recordId of removeRecordIds) recordsById.delete(recordId);
    const generation = this.latestGeneration ?? "legacy";
    this.generations.set(generation, [...recordsById.values()]);
  }

  validateGeneration(): Promise<void> {
    return Promise.resolve();
  }

  searchVector(): Promise<[]> {
    return Promise.resolve([]);
  }

  searchLexical(): Promise<MemoryLexicalSearchHit[]> {
    return Promise.resolve([]);
  }

  private rows(generation?: string): MemoryVectorRow[] {
    const selected = generation ?? this.latestGeneration;
    return this.generations.get(selected ?? "") ?? [];
  }
}
