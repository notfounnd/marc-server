import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveCallIdentity,
  type CallIdentity
} from "../src/mcp/call-identity.js";

const THREAD = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const OTHER_THREAD = "01a1db97-ef96-75b0-b0f4-c37202718dae";
const FACTS = { pid: 200, ppid: 100, hostId: "host-a" };

const CODEX_IDENTITY: CallIdentity = {
  client: "codex",
  nativeSessionId: THREAD,
  ...FACTS
};
const CLAUDE_IDENTITY: CallIdentity = {
  client: "claude-code",
  nativeSessionId: "1111",
  ...FACTS
};

const RESOLUTION_ROWS: Array<{
  name: string;
  envSessionId: string | undefined;
  meta: unknown;
  expected: CallIdentity | undefined;
}> = [
  {
    name: "a valid thread alone is the Codex identity of the call",
    envSessionId: undefined,
    meta: { threadId: THREAD },
    expected: CODEX_IDENTITY
  },
  {
    name: "an uppercase thread is normalized to the lowercase Codex identity",
    envSessionId: undefined,
    meta: { threadId: THREAD.toUpperCase() },
    expected: CODEX_IDENTITY
  },
  {
    name: "a session alone is the Claude Code identity",
    envSessionId: "1111",
    meta: undefined,
    expected: CLAUDE_IDENTITY
  },
  {
    name: "a call with a _meta but no thread keeps the Claude Code identity",
    envSessionId: "1111",
    meta: { progressToken: "token" },
    expected: CLAUDE_IDENTITY
  },
  {
    name: "a thread equal to the session keeps the Claude Code client",
    envSessionId: THREAD,
    meta: { threadId: THREAD },
    expected: { ...CODEX_IDENTITY, client: "claude-code" }
  },
  {
    name: "a thread that differs from the session gives no identity",
    envSessionId: "1111",
    meta: { threadId: OTHER_THREAD },
    expected: undefined
  },
  {
    name: "a malformed thread gives no identity, even with a session",
    envSessionId: "1111",
    meta: { threadId: "not-a-uuid" },
    expected: undefined
  },
  {
    name: "a malformed thread gives no identity without a session",
    envSessionId: undefined,
    meta: { threadId: "not-a-uuid" },
    expected: undefined
  },
  {
    name: "a thread that is not a string gives no identity",
    envSessionId: undefined,
    meta: { threadId: 42 },
    expected: undefined
  },
  {
    name: "no source at all gives no identity",
    envSessionId: undefined,
    meta: undefined,
    expected: undefined
  }
];

for (const row of RESOLUTION_ROWS) {
  test(`call identity: ${row.name}`, () => {
    assert.deepEqual(
      resolveCallIdentity({
        envSessionId: row.envSessionId,
        meta: row.meta,
        ...FACTS
      }),
      row.expected
    );
  });
}

test("a resolved call identity is immutable", () => {
  const call = resolveCallIdentity({
    envSessionId: undefined,
    meta: { threadId: THREAD },
    ...FACTS
  });
  assert.equal(Object.isFrozen(call), true);
});
