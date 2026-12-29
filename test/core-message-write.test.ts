import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { attachArtifactInWorkspace } from "../src/core/artifacts.js";
import {
  appendMessageInWorkspace,
  createThreadInWorkspace
} from "../src/core/threads.js";
import { initWorkspace } from "../src/core/workspace.js";

type Failure = { code?: string; details?: unknown; message?: string };

/** The rejection of a promise, or undefined when it resolves. */
function failureOf(promise: Promise<unknown>): Promise<Failure | undefined> {
  return promise.then(
    () => undefined,
    (error: Failure) => error
  );
}

/** A lock whose writer runs to completion and whose release then fails, as a Windows handle can. */
async function runThenFailRelease<T>(
  _marcPath: string,
  _resource: string,
  writer: () => Promise<T>
): Promise<T> {
  await writer();
  throw Object.assign(new Error("EPERM: release refused"), { code: "EPERM" });
}

const MESSAGE = {
  agentId: "claude-dev",
  body: "Hello.",
  role: "developer",
  artifacts: []
};

test("a suffix is refused before any write, with the full ID requirement", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-core-write-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const info = await initWorkspace(root);
  const thread = await createThreadInWorkspace(info, "Suffix refusal");
  const suffix = thread.id.slice(-8);
  const writes: string[] = [];

  const failure = await failureOf(
    appendMessageInWorkspace(info, suffix, MESSAGE, {
      appendFile: async (file) => {
        writes.push(file);
      }
    })
  );

  assert.deepEqual(
    { code: failure?.code, details: failure?.details, writes: writes.length },
    {
      code: "thread_not_found",
      details: { requirement: "full_thread_id" },
      writes: 0
    }
  );
});

test("an unknown full ID is refused before the append", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-core-write-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const info = await initWorkspace(root);
  const writes: string[] = [];

  const failure = await failureOf(
    appendMessageInWorkspace(info, "missing-thread-0badcafe", MESSAGE, {
      appendFile: async (file) => {
        writes.push(file);
      }
    })
  );

  assert.deepEqual(
    { code: failure?.code, writes: writes.length },
    {
      code: "thread_not_found",
      writes: 0
    }
  );
});

test("an empty body is refused as message_rejected before any write", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-core-write-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const info = await initWorkspace(root);
  const thread = await createThreadInWorkspace(info, "Empty refusal");
  const writes: string[] = [];

  const failure = await failureOf(
    appendMessageInWorkspace(
      info,
      thread.id,
      { ...MESSAGE, body: "   " },
      {
        appendFile: async (file) => {
          writes.push(file);
        }
      }
    )
  );

  assert.deepEqual(
    { code: failure?.code, details: failure?.details, writes: writes.length },
    { code: "message_rejected", details: { rule: "empty" }, writes: 0 }
  );
});

test("a failed append after it started is message_write_uncertain and never says not written", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-core-write-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const info = await initWorkspace(root);
  const thread = await createThreadInWorkspace(info, "Uncertain write");
  const writes: string[] = [];

  const failure = await failureOf(
    appendMessageInWorkspace(info, thread.id, MESSAGE, {
      appendFile: async (file) => {
        writes.push(file);
        throw Object.assign(new Error("EIO: disk I/O error"), { code: "EIO" });
      }
    })
  );

  assert.deepEqual(
    { code: failure?.code, writes: writes.length },
    { code: "message_write_uncertain", writes: 1 }
  );
  assert.equal(failure?.message?.includes("not written"), false);
  assert.equal(failure?.message?.includes("EIO"), false);
});

test("a lock release that fails after the append is message_write_uncertain, and the message is in CHAT", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-core-write-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const info = await initWorkspace(root);
  const thread = await createThreadInWorkspace(info, "Release failure");

  const failure = await failureOf(
    appendMessageInWorkspace(info, thread.id, MESSAGE, {
      withLock: runThenFailRelease
    })
  );
  const chat = await fs.readFile(
    path.join(info.marcPath, "threads", thread.id, "CHAT.md"),
    "utf8"
  );

  assert.deepEqual(
    { code: failure?.code, posted: chat.split("Hello.").length - 1 },
    { code: "message_write_uncertain", posted: 1 }
  );
});

test("a thread ID with path syntax is invalid_thread_id for a message and for an artifact, and nothing is created", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "marc-core-write-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const info = await initWorkspace(root);
  const writes: string[] = [];
  const escapingId = "../escape-00000000";

  const messageFailure = await failureOf(
    appendMessageInWorkspace(info, escapingId, MESSAGE, {
      appendFile: async (file) => {
        writes.push(file);
      }
    })
  );
  const artifactFailure = await failureOf(
    attachArtifactInWorkspace(info, escapingId, "plan.md", "Plan.")
  );
  const threadsFolder = await fs.readdir(path.join(info.marcPath, "threads"));

  assert.deepEqual(
    {
      message: messageFailure?.code,
      artifact: artifactFailure?.code,
      writes: writes.length,
      threads: threadsFolder
    },
    {
      message: "invalid_thread_id",
      artifact: "invalid_thread_id",
      writes: 0,
      threads: []
    }
  );
});
