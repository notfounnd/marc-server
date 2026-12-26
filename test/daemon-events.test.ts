import assert from "node:assert/strict";
import { waitUntil } from "./wait-until.js";
import { EventEmitter } from "node:events";
import path from "node:path";
import test from "node:test";
import { UiEventBus } from "../src/daemon/events.js";
import { tempWorkspace } from "./memory-test-helpers.js";

class FakeResponse extends EventEmitter {
  readonly writes: string[] = [];

  writeHead(): this {
    return this;
  }

  write(chunk: string): boolean {
    this.writes.push(chunk);
    return true;
  }
}

async function waitFor(assertion: () => boolean): Promise<void> {
  await waitUntil(assertion, {
    timeoutMs: 500,
    intervalMs: 5,
    describe: () => "The event bus state"
  });
}

function workspaceChangedCount(response: FakeResponse): number {
  return response.writes.filter((write) => write.includes("workspace-changed"))
    .length;
}

test("does not poll memory rebuild state without UI clients", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const info = await tempWorkspace();
  let checks = 0;
  const events = new UiEventBus(undefined, {
    memoryRebuildIntervalMs: 5,
    readMemoryRebuildActive: async () => {
      checks += 1;
      return true;
    }
  });
  const missingMarcPath = path.join(info.marcPath, "missing-workspace");

  try {
    await events.watchWorkspace({ ...info, marcPath: missingMarcPath });
    // Virtual time: a poll scheduled for these 20 ms would have run during this tick.
    t.mock.timers.tick(20);
    assert.equal(checks, 0);
  } finally {
    events.close();
  }
});

test("sends workspace changes only for memory rebuild state transitions", async () => {
  const info = await tempWorkspace();
  let rebuilding = false;
  let reads = 0;
  const events = new UiEventBus(undefined, {
    memoryRebuildIntervalMs: 5,
    readMemoryRebuildActive: async () => {
      reads += 1;
      return rebuilding;
    }
  });
  const response = new FakeResponse();
  const missingMarcPath = path.join(info.marcPath, "missing-workspace");

  try {
    await events.watchWorkspace({ ...info, marcPath: missingMarcPath });
    events.connect(response as never);
    await waitFor(() => reads > 0);
    response.writes.length = 0;

    rebuilding = true;
    await waitFor(() => workspaceChangedCount(response) === 1);
    // A later poll proves the bus already read the state after the change: three more reads, and no second change.
    const seen = reads;
    await waitFor(() => reads >= seen + 3);
    assert.equal(workspaceChangedCount(response), 1);

    rebuilding = false;
    await waitFor(() => workspaceChangedCount(response) === 2);
  } finally {
    events.close();
  }
});
