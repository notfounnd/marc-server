import assert from "node:assert/strict";
import test from "node:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { CallIdentity } from "../src/mcp/call-identity.js";
import type { McpOptions } from "../src/mcp/types.js";
import { DAEMON_RETRY_GAP_MS } from "../src/core/daemon-retry.js";
import { fakeRetryClock } from "./fake-retry-clock.js";
import {
  LISTENER_DAEMON_WINDOW_MS,
  registerListenerTool
} from "../src/mcp/listener-tool.js";
import { McpToolCoordinator } from "../src/mcp/tool-registration.js";
import { workspaceWithThread } from "./daemon-session-http-fixtures.js";
import { removeWorkspace } from "./daemon-session-http-fixtures.js";

type Handler = (input: unknown, context: unknown) => Promise<unknown>;

/** A Codex identity for any call that names a session, and none for a call that names none. */
const CODEX_CALL: CallIdentity = Object.freeze({
  client: "codex",
  nativeSessionId: "helper-codex",
  pid: 4500,
  ppid: 4100,
  hostId: "host-1"
});

/** The `_meta` of a Codex call, and the identity the resolver gives to exactly that meta. A call without meta has none. */
const CODEX_META = { threadId: "01a1db96-2497-7a60-93c0-41f7b700bb06" };
const CALL_BY_META = new Map<unknown, CallIdentity>([[CODEX_META, CODEX_CALL]]);

/**
 * Registers the listener tool through the real registration path, with a call resolver the test fixes.
 * A call with `_meta` is a Codex call; a call without it has no identity.
 */
async function toolWith(
  t: { after(fn: () => unknown): void },
  env: NodeJS.ProcessEnv = {},
  options: McpOptions = {}
) {
  const ws = await workspaceWithThread();
  t.after(() => removeWorkspace(ws.root));
  let handler: Handler | undefined;
  const server = {
    registerTool(_name: string, _config: unknown, callback: Handler) {
      handler = callback;
    }
  } as unknown as McpServer;
  const coordinator = new McpToolCoordinator(undefined, undefined, (meta) =>
    CALL_BY_META.get(meta)
  );
  registerListenerTool(server, coordinator, ws.root, options, env);
  return {
    threadId: ws.threadId,
    call: (input: Record<string, unknown>, meta?: unknown) =>
      (handler as Handler)(input, {
        mcpReq: { signal: new AbortController().signal, _meta: meta }
      })
  };
}

test("under a supervised turn, enroll, confirm and arm are refused with supervised_turn before the daemon is asked", async (t) => {
  const tool = await toolWith(t, {
    MARC_SUPERVISOR_RUN_ID: "run-supervised-1"
  });
  const meta = CODEX_META;
  const enroll = await tool.call(
    {
      action: "enroll",
      threadId: tool.threadId,
      recipient: "codex-helper",
      bootstrapConfirmed: true
    },
    meta
  );
  const confirm = await tool.call(
    {
      action: "confirm",
      threadId: tool.threadId,
      enrollmentId: "enr-1",
      bootstrapConfirmed: true
    },
    meta
  );
  const arm = await tool.call(
    {
      action: "arm",
      threadId: tool.threadId,
      recipient: "codex-helper",
      bootstrapConfirmed: true
    },
    meta
  );
  for (const result of [enroll, confirm, arm]) {
    assert.match(JSON.stringify(result), /supervised_turn/);
  }
});

test("a call that is not a Codex call is refused before the daemon is asked", async (t) => {
  const tool = await toolWith(t);
  const result = await tool.call({
    action: "enroll",
    threadId: tool.threadId,
    recipient: "codex-software-architect",
    bootstrapConfirmed: true
  });
  assert.match(JSON.stringify(result), /codex_only/);
});

test("a Codex call that omits the field its action needs is refused before the daemon is asked", async (t) => {
  const tool = await toolWith(t);
  const enroll = await tool.call(
    { action: "enroll", threadId: tool.threadId, bootstrapConfirmed: true },
    CODEX_META
  );
  const confirm = await tool.call(
    { action: "confirm", threadId: tool.threadId, bootstrapConfirmed: true },
    CODEX_META
  );
  assert.match(JSON.stringify(enroll), /recipient is required for enroll/);
  assert.match(JSON.stringify(confirm), /enrollmentId is required for confirm/);
});

type Answer = () => Promise<Response>;

/** A daemon that is unreachable: the call fails the way a refused connection does. */
const UNREACHABLE: Answer = () => Promise.reject(new TypeError("fetch failed"));

/** A daemon answer with this status and JSON body. */
function answerWith(status: number, body: unknown): Answer {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" }
    });
}

const GRANTED_ARM = answerWith(200, { decision: "armed", waitId: "wait-1" });

/** A daemon that takes each call's next answer, and repeats the last one. Its calls are counted. */
function daemonOf(answers: readonly Answer[]) {
  let calls = 0;
  const fetcher = (async () => {
    const answer = answers[Math.min(calls, answers.length - 1)];
    calls += 1;
    return answer();
  }) as typeof fetch;
  return { fetcher, calls: () => calls };
}

/** A listener tool wired to a fake daemon and a fake clock, so an outage is read with no real wait. */
async function listenerWith(
  t: { after(fn: () => unknown): void },
  answers: readonly Answer[]
) {
  const daemon = daemonOf(answers);
  const clock = fakeRetryClock();
  const tool = await toolWith(
    t,
    {},
    {
      daemonUrl: "http://127.0.0.1:9",
      token: "token-1",
      activationFetch: daemon.fetcher,
      retryClock: clock
    }
  );
  return { tool, daemon, clock };
}

const ARM = {
  action: "arm",
  recipient: "codex-helper",
  bootstrapConfirmed: true
};

test("an arm that finds the daemon unreachable for less than the window succeeds once the daemon answers", async (t) => {
  const { tool, daemon, clock } = await listenerWith(t, [
    UNREACHABLE,
    answerWith(503, { error: "restarting" }),
    GRANTED_ARM
  ]);
  const result = await tool.call(
    { ...ARM, threadId: tool.threadId },
    CODEX_META
  );
  assert.match(JSON.stringify(result), /wait-1/);
  assert.deepEqual(
    [daemon.calls(), clock.sleeps],
    [3, [DAEMON_RETRY_GAP_MS, DAEMON_RETRY_GAP_MS]]
  );
});

test("an arm whose daemon stays unreachable past the window ends as daemon_unavailable", async (t) => {
  const { tool, daemon } = await listenerWith(t, [UNREACHABLE]);
  const result = await tool.call(
    { ...ARM, threadId: tool.threadId },
    CODEX_META
  );
  assert.match(JSON.stringify(result), /daemon_unavailable/);
  // The attempts are at 0, 1.5 s, and so on, and the last one is at the end of the 30 s listener window.
  assert.equal(
    daemon.calls(),
    LISTENER_DAEMON_WINDOW_MS / DAEMON_RETRY_GAP_MS + 1
  );
});

test("an arm refused by the token is final at once, with no retry", async (t) => {
  const { tool, daemon, clock } = await listenerWith(t, [
    answerWith(401, { error: "unauthorized" })
  ]);
  const result = await tool.call(
    { ...ARM, threadId: tool.threadId },
    CODEX_META
  );
  assert.match(JSON.stringify(result), /listener_refused/);
  assert.deepEqual([daemon.calls(), clock.sleeps], [1, []]);
});

test("a revoke makes one attempt: only the arming actions wait out an outage", async (t) => {
  const { tool, daemon } = await listenerWith(t, [UNREACHABLE]);
  const result = await tool.call(
    {
      action: "revoke",
      threadId: tool.threadId,
      recipient: "codex-helper",
      bootstrapConfirmed: true
    },
    CODEX_META
  );
  assert.match(JSON.stringify(result), /daemon_unavailable/);
  assert.equal(daemon.calls(), 1);
});
