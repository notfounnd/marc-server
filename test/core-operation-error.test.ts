import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { OperationError } from "../src/core/operation-error.js";
import { withWorkspaceWriteLock } from "../src/core/write-coordination.js";
import { McpToolCoordinator } from "../src/mcp/tool-registration.js";

type Envelope = {
  isError?: boolean;
  error: { code: string; message: string; details?: Record<string, unknown> };
};

/** Runs one handler through the coordinator the MCP tools use, and returns the envelope it answers. */
async function envelopeOf(handler: () => Promise<unknown>): Promise<Envelope> {
  const coordinator = new McpToolCoordinator();
  const result = await coordinator.execute(handler);
  const text = (result.content[0] as { text: string }).text;
  return { isError: result.isError, ...JSON.parse(text) } as Envelope;
}

test("an operation error answers its code, message and safe details through the tool envelope", async () => {
  const envelope = await envelopeOf(async () => {
    throw new OperationError("message_rejected", "Message is empty.", {
      rule: "empty"
    });
  });

  assert.deepEqual(envelope, {
    isError: true,
    error: {
      code: "message_rejected",
      message: "Message is empty.",
      details: { rule: "empty" }
    }
  });
});

test("an operation error without details answers no details key", async () => {
  const envelope = await envelopeOf(async () => {
    throw new OperationError(
      "agent_not_found",
      "The agent profile was not found."
    );
  });

  assert.deepEqual(envelope, {
    isError: true,
    error: {
      code: "agent_not_found",
      message: "The agent profile was not found."
    }
  });
});

test("an unexpected error stays internal_error and leaks no detail", async () => {
  const envelope = await envelopeOf(async () => {
    throw new Error("EACCES: /home/user/.marc/secret token=abc123");
  });

  assert.deepEqual(envelope, {
    isError: true,
    error: { code: "internal_error", message: "Tool execution failed." }
  });
});

test("a real lock timeout answers write_lock_timeout with the logical resource kind only", async (t) => {
  const marcPath = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-operation-error-")
  );
  t.after(() => fs.rm(marcPath, { recursive: true, force: true }));
  const resource = "thread:cafe1234abcd5678";
  let entered: () => void = () => undefined;
  const enteredFirst = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = withWorkspaceWriteLock(marcPath, resource, async () => {
    entered();
    await released;
  });
  await enteredFirst;

  const envelope = await envelopeOf(() =>
    withWorkspaceWriteLock(marcPath, resource, async () => undefined, {
      retryDelayMs: 5,
      timeoutMs: 20
    })
  );
  release();
  await first;

  assert.deepEqual(envelope, {
    isError: true,
    error: {
      code: "write_lock_timeout",
      message: "A write lock stayed busy. Retrying is safe.",
      details: { resource: "thread" }
    }
  });
  assert.equal(JSON.stringify(envelope).includes("cafe1234"), false);
});
