import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { threadIndexPath } from "../src/core/thread-index.js";
import {
  createThreadInWorkspace,
  listThreadsInWorkspace
} from "../src/core/threads.js";
import {
  initWorkspace,
  readThreadInfo,
  rebuildThreadIndexInBackground
} from "../src/core/workspace.js";
import { failureOf, holdIndexLock } from "./thread-index-lock-fixtures.js";
import { waitUntil } from "./wait-until.js";

/** How long the lock stays held: far longer than an unlocked one-thread rebuild takes. */
const LOCKED_WINDOW_MS = 1_000;

async function exists(filePath: string): Promise<boolean> {
  return fs.stat(filePath).then(
    () => true,
    () => false
  );
}

async function workspaceRoot(t: TestContext): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-thread-read-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test(
  "reads and listings answer while the thread index lock is held, and the index file does not change",
  { timeout: 5_000 },
  async (t) => {
    const root = await workspaceRoot(t);
    const info = await initWorkspace(root);
    const open = await createThreadInWorkspace(info, "Open read");
    const closed = await createThreadInWorkspace(info, "Closed read");
    await fs.writeFile(
      path.join(info.marcPath, "threads", closed.id, "SUMMARY.md"),
      "# Summary\n\nClosed: `2026-12-28T10:00:00.000Z`\n"
    );
    const listedBefore = await listThreadsInWorkspace(info, { status: "all" });
    const indexPath = threadIndexPath(info.marcPath);
    const indexBefore = await fs.readFile(indexPath, "utf8");

    const release = await holdIndexLock(info.marcPath);
    t.after(release);
    const openInfo = await readThreadInfo(root, open.id);
    const closedInfo = await readThreadInfo(root, closed.id);
    const listedWhileHeld = await listThreadsInWorkspace(info, {
      status: "all"
    });
    await release();

    assert.deepEqual(
      {
        openStatus: openInfo.status,
        openCreatedAt: openInfo.createdAt,
        closedStatus: closedInfo.status,
        closedCreatedAt: closedInfo.createdAt,
        closedAt: closedInfo.closedAt
      },
      {
        openStatus: "open",
        openCreatedAt: open.createdAt,
        closedStatus: "closed",
        closedCreatedAt: closed.createdAt,
        closedAt: "2026-12-28T10:00:00.000Z"
      }
    );
    assert.deepEqual(listedWhileHeld, listedBefore);
    assert.equal(await fs.readFile(indexPath, "utf8"), indexBefore);
  }
);

test(
  "a case-changed ID, a path, and a linked folder are thread_not_found for reads",
  { timeout: 5_000 },
  async (t) => {
    const root = await workspaceRoot(t);
    const info = await initWorkspace(root);
    const thread = await createThreadInWorkspace(info, "Refused read");
    const linkId = "link-read-abcdef12";
    await fs.symlink(
      path.join(info.marcPath, "threads", thread.id),
      path.join(info.marcPath, "threads", linkId),
      "junction"
    );

    const codes = await Promise.all(
      [thread.id.toUpperCase(), `../threads/${thread.id}`, linkId].map(
        async (id) => (await failureOf(readThreadInfo(root, id)))?.code
      )
    );

    assert.deepEqual(codes, [
      "thread_not_found",
      "thread_not_found",
      "thread_not_found"
    ]);
  }
);

test(
  "a thread folder removed after its check is thread_not_found, not an internal error",
  { timeout: 5_000 },
  async (t) => {
    const root = await workspaceRoot(t);
    const info = await initWorkspace(root);
    const thread = await createThreadInWorkspace(info, "Vanishing read");
    const threadPath = path.join(info.marcPath, "threads", thread.id);
    const realStat = fs.stat;
    t.mock.method(
      fs,
      "stat",
      async (target: string) => {
        await fs.rm(threadPath, { recursive: true, force: true });
        return realStat(target);
      },
      { times: 1 }
    );

    const error = await failureOf(readThreadInfo(root, thread.id));

    assert.equal(error?.code, "thread_not_found");
  }
);

test(
  "the background rebuild still waits for the thread index lock",
  { timeout: 10_000 },
  async (t) => {
    const root = await workspaceRoot(t);
    const info = await initWorkspace(root);
    await createThreadInWorkspace(info, "Rebuilt later");
    const indexPath = threadIndexPath(info.marcPath);
    await fs.rm(indexPath, { force: true });

    const release = await holdIndexLock(info.marcPath);
    t.after(release);
    const rebuild = rebuildThreadIndexInBackground(root);
    const lockedSince = Date.now();
    await waitUntil(() => Date.now() - lockedSince >= LOCKED_WINDOW_MS, {
      timeoutMs: LOCKED_WINDOW_MS + 5_000,
      describe: () => "the locked window"
    });
    const writtenWhileLocked = await exists(indexPath);
    await release();
    await rebuild;

    assert.equal(writtenWhileLocked, false);
    assert.equal(await exists(indexPath), true);
    const index = JSON.parse(await fs.readFile(indexPath, "utf8")) as {
      threads: unknown[];
    };
    assert.equal(index.threads.length, 1);
  }
);
