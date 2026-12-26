import assert from "node:assert/strict";
import { waitUntil } from "./wait-until.js";
import test from "node:test";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CallIdentity } from "../src/mcp/call-identity.js";
import {
  createSessionIdentity,
  type SessionIdentity
} from "../src/mcp/session-identity.js";
import {
  McpToolCoordinator,
  registerMcpTool
} from "../src/mcp/tool-registration.js";

const NOW_ISO = "2026-11-03T12:00:00.000Z";
const FIRST_THREAD = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const SECOND_THREAD = "01a1db97-ef96-75b0-b0f4-c37202718dae";

type Seen = { label: string; call: CallIdentity | undefined };

/**
 * A probe tool registered through the real registration path. Each call waits at a gate, so the test can
 * interleave calls and release them in any order.
 */
function probeTool(identity: SessionIdentity) {
  let invoke: (label: string, meta: unknown) => Promise<unknown> = async () =>
    undefined;
  const gates = new Map<string, () => void>();
  const seen: Seen[] = [];
  const server = {
    registerTool(
      _name: string,
      _config: unknown,
      callback: (input: { label: string }, context: unknown) => Promise<unknown>
    ) {
      invoke = (label, meta) =>
        callback(
          { label },
          { mcpReq: { signal: new AbortController().signal, _meta: meta } }
        );
    }
  } as unknown as McpServer;
  const coordinator = new McpToolCoordinator(
    undefined,
    undefined,
    identity.callOf
  );
  registerMcpTool(
    server,
    coordinator,
    "probe",
    "Probe the identity of one call.",
    z.object({ label: z.string() }),
    async (input, call) => {
      seen.push({ label: input.label, call });
      await new Promise<void>((release) => gates.set(input.label, release));
      return { content: [{ type: "text", text: input.label }] };
    }
  );
  return {
    invoke,
    release: (label: string) => gates.get(label)?.(),
    seen: () => seen
  };
}

/** Waits until the probe has started the given number of calls, so the next call begins after them. */
async function started(
  probe: { seen: () => Seen[] },
  count: number
): Promise<void> {
  await waitUntil(() => probe.seen().length === count, {
    timeoutMs: 5_000,
    intervalMs: 5,
    describe: () => `${count} started call(s)`
  });
}

test("interleaved calls of two sessions in one process keep their own identities", async () => {
  const identity = createSessionIdentity({
    env: {},
    pid: 200,
    ppid: 100,
    hostId: "host-a",
    now: () => NOW_ISO
  });
  const probe = probeTool(identity);
  const first = probe.invoke("first", { threadId: FIRST_THREAD });
  const second = probe.invoke("second", { threadId: SECOND_THREAD });
  await started(probe, 2);
  const bare = probe.invoke("bare", undefined);
  await started(probe, 3);
  probe.release("second");
  probe.release("first");
  probe.release("bare");
  await Promise.all([first, second, bare]);

  assert.deepEqual(
    probe.seen().map((entry) => [entry.label, entry.call?.nativeSessionId]),
    [
      ["first", FIRST_THREAD],
      ["second", SECOND_THREAD],
      ["bare", undefined]
    ]
  );
  assert.deepEqual(
    identity
      .heartbeatFields()
      .associations.map((entry) => entry.nativeSessionId),
    [FIRST_THREAD, SECOND_THREAD]
  );
});

test("a call that names no identity is not given the identity of a call still in flight", async () => {
  const identity = createSessionIdentity({
    env: {},
    pid: 200,
    ppid: 100,
    hostId: "host-a",
    now: () => NOW_ISO
  });
  const probe = probeTool(identity);
  const pending = probe.invoke("pending", { threadId: FIRST_THREAD });
  await started(probe, 1);
  const unnamed = probe.invoke("unnamed", { threadId: "not-a-uuid" });
  await started(probe, 2);
  probe.release("unnamed");
  probe.release("pending");
  await Promise.all([pending, unnamed]);

  assert.deepEqual(
    probe.seen().map((entry) => [entry.label, entry.call?.nativeSessionId]),
    [
      ["pending", FIRST_THREAD],
      ["unnamed", undefined]
    ]
  );
  assert.equal(identity.heartbeatFields().associations.length, 1);
});
