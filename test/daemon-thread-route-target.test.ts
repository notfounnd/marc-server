import assert from "node:assert/strict";
import fs from "node:fs/promises";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import type { WorkspaceInfo } from "../src/core/types.js";
import { createThreadInWorkspace } from "../src/core/threads.js";
import { initWorkspace } from "../src/core/workspace.js";
import { threadFor, type TargetContext } from "../src/daemon/route-targets.js";
import type { DaemonStore } from "../src/daemon/store.js";
import { holdIndexLock } from "./thread-index-lock-fixtures.js";

/** A route context whose response records the status it writes and whose store knows one workspace. */
function routeContextOf(info: WorkspaceInfo): {
  context: TargetContext;
  statuses: number[];
} {
  const statuses: number[] = [];
  const response = {
    writeHead: (status: number) => {
      statuses.push(status);
    },
    end: () => undefined
  } as unknown as http.ServerResponse;
  const store = {
    getWorkspace: async () => info
  } as unknown as DaemonStore;
  return { context: { store, response }, statuses };
}

async function workspaceRoot(t: TestContext): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-route-target-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test(
  "a thread route finds its thread while the thread index lock is held",
  { timeout: 5_000 },
  async (t) => {
    const root = await workspaceRoot(t);
    const info = await initWorkspace(root);
    const thread = await createThreadInWorkspace(info, "Route read");
    const release = await holdIndexLock(info.marcPath);
    t.after(release);
    const { context, statuses } = routeContextOf(info);

    const target = await threadFor(context, root, thread.id);
    await release();

    assert.equal(target?.thread.id, thread.id);
    assert.deepEqual(statuses, []);
  }
);

test(
  "a thread route refuses a case-changed ID, a path, and a linked folder with 404",
  { timeout: 5_000 },
  async (t) => {
    const root = await workspaceRoot(t);
    const info = await initWorkspace(root);
    const thread = await createThreadInWorkspace(info, "Route refusal");
    const linkId = "link-route-abcdef12";
    await fs.symlink(
      path.join(info.marcPath, "threads", thread.id),
      path.join(info.marcPath, "threads", linkId),
      "junction"
    );

    const outcomes = await Promise.all(
      [thread.id.toUpperCase(), `../threads/${thread.id}`, linkId].map(
        async (id) => {
          const { context, statuses } = routeContextOf(info);
          const target = await threadFor(context, root, id);
          return { found: target !== undefined, statuses };
        }
      )
    );

    assert.deepEqual(outcomes, [
      { found: false, statuses: [404] },
      { found: false, statuses: [404] },
      { found: false, statuses: [404] }
    ]);
  }
);
