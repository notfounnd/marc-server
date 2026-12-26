import assert from "node:assert/strict";
import test from "node:test";
import {
  MemoryInferenceManager,
  type MemoryInferenceClient
} from "../src/core/memory/index.js";
import type { MemoryInferenceRequest } from "../src/core/memory/inference-protocol.js";
import type { MemoryInferenceRole } from "../src/core/memory/model-config.js";
import { tempWorkspace } from "./memory-test-helpers.js";

type Reply = Awaited<ReturnType<MemoryInferenceClient["request"]>>;

/** The reply the fake gives to each action it names. */
const REPLIES: Record<string, (request: MemoryInferenceRequest) => Reply> = {
  prepare: () => ({ prepared: true }),
  memoryUsage: () => ({
    memoryUsage: {
      arrayBuffers: 1,
      external: 2,
      heapTotal: 3,
      heapUsed: 4,
      rss: 5
    }
  }),
  rerank: (request) => ({
    scores: (request as { documents: string[] }).documents.map(() => 1)
  }),
  interpret: () => ({ text: "0" })
};

/** The reply to every other action: an embedding of one vector. */
const EMBEDDING: (request: MemoryInferenceRequest) => Reply = () => ({
  vectors: [[1]]
});

class FakeInferenceClient implements MemoryInferenceClient {
  disposeCalls = 0;
  requests: MemoryInferenceRequest[] = [];
  /** Settles when the manager disposes this client, so a test waits for the event itself. */
  readonly disposed: Promise<void>;
  private markDisposed: () => void = () => undefined;

  constructor() {
    this.disposed = new Promise<void>((resolve) => {
      this.markDisposed = resolve;
    });
  }

  async request(request: MemoryInferenceRequest): Promise<Reply> {
    this.requests.push(request);
    return (REPLIES[request.action] ?? EMBEDDING)(request);
  }

  async dispose(): Promise<void> {
    this.disposeCalls += 1;
    this.markDisposed();
  }
}

test("reuses an inference worker within the idle TTL and terminates it afterward", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const info = await tempWorkspace();
  const clients: FakeInferenceClient[] = [];
  const manager = new MemoryInferenceManager(() => {
    const client = new FakeInferenceClient();
    clients.push(client);
    return client;
  }, 10);

  await manager.run(info, "embedding", { action: "embedQuery", text: "first" });
  await manager.run(info, "embedding", {
    action: "embedQuery",
    text: "second"
  });

  assert.equal(clients.length, 1);
  assert.equal(clients[0]?.requests.length, 2);
  t.mock.timers.tick(10);
  await (clients[0] as FakeInferenceClient).disposed;

  await manager.disposeAll();
  assert.equal(clients[0]?.disposeCalls, 1);
});

test("keeps inference workers isolated by workspace and role", async () => {
  const first = await tempWorkspace();
  const second = await tempWorkspace();
  const clients: FakeInferenceClient[] = [];
  const manager = new MemoryInferenceManager(() => {
    const client = new FakeInferenceClient();
    clients.push(client);
    return client;
  }, 1_000);

  await manager.run(first, "embedding", {
    action: "embedQuery",
    text: "first"
  });
  await manager.run(first, "reranking", {
    action: "rerank",
    batchSize: 2,
    documents: ["first"],
    query: "first"
  });
  await manager.run(second, "embedding", {
    action: "embedQuery",
    text: "second"
  });
  await manager.run(first, "interpretation", {
    action: "interpret",
    originalQuery: "toogle",
    variants: ["toogle", "toggle"]
  });

  assert.equal(clients.length, 4);
  assert.deepEqual(
    manager.activeWorkers(first).map(({ role }) => role),
    ["embedding", "interpretation", "reranking"]
  );
  await manager.disposeAll();
});

/** Idle time before each role's worker is disposed: the interpretation role keeps its worker longer. */
const IDLE_TTL_MS: Record<MemoryInferenceRole, number> = {
  embedding: 10,
  interpretation: 80,
  reranking: 10
};

test("applies idle TTL independently for each inference role", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const info = await tempWorkspace();
  const clients = new Map<string, FakeInferenceClient>();
  const manager = new MemoryInferenceManager(
    (_info, role) => {
      const client = new FakeInferenceClient();
      clients.set(role, client);
      return client;
    },
    (role) => IDLE_TTL_MS[role]
  );

  await manager.run(info, "embedding", {
    action: "embedQuery",
    text: "first"
  });
  await manager.run(info, "interpretation", {
    action: "interpret",
    originalQuery: "toogle",
    variants: ["toogle", "toggle"]
  });

  t.mock.timers.tick(IDLE_TTL_MS.embedding);
  await (clients.get("embedding") as FakeInferenceClient).disposed;
  assert.equal(clients.get("interpretation")?.disposeCalls, 0);

  t.mock.timers.tick(IDLE_TTL_MS.interpretation - IDLE_TTL_MS.embedding);
  await (clients.get("interpretation") as FakeInferenceClient).disposed;

  await manager.disposeAll();
});
