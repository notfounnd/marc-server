import assert from "node:assert/strict";
import test from "node:test";
import {
  fieldsOf,
  resolveCallIdentity,
  type CallIdentity
} from "../src/mcp/call-identity.js";
import {
  createClientOrigin,
  type ClientOrigin
} from "../src/mcp/client-origin.js";

/**
 * The identity of one MCP call. A call that names a client other than Claude Code has no Claude identity, whatever the
 * environment says, and a Codex call keeps its thread. Only a Claude Code call carries the origin of its process.
 */
const SESSION = "11111111-1111-4111-8111-111111111111";
const THREAD = "22222222-2222-4222-8222-222222222222";
const CLAUDE_INFO = {
  "io.modelcontextprotocol/clientInfo": { name: "claude-code", version: "1" }
};
const OTHER_INFO = {
  "io.modelcontextprotocol/clientInfo": { name: "other-client", version: "1" }
};
const ORIGIN: ClientOrigin = createClientOrigin({
  pid: 300,
  chain: async () => ({ status: "unavailable", reason: "command_failed" }),
  ordering: "reparented",
  levels: 8
});

type IdentityRow = {
  name: string;
  envSessionId: string | undefined;
  meta: unknown;
  origin: ClientOrigin | undefined;
  client: string | undefined;
  nativeSessionId: string | undefined;
  callOrigin: ClientOrigin | undefined;
};

const IDENTITY_ROWS: IdentityRow[] = [
  {
    name: "a Claude call with no clientInfo carries its process origin",
    envSessionId: SESSION,
    meta: undefined,
    origin: ORIGIN,
    client: "claude-code",
    nativeSessionId: SESSION,
    callOrigin: ORIGIN
  },
  {
    name: "a Claude call that names claude-code carries its process origin",
    envSessionId: SESSION,
    meta: CLAUDE_INFO,
    origin: ORIGIN,
    client: "claude-code",
    nativeSessionId: SESSION,
    callOrigin: ORIGIN
  },
  {
    name: "a Claude call from an MCP process with no origin reader has no origin",
    envSessionId: SESSION,
    meta: CLAUDE_INFO,
    origin: undefined,
    client: "claude-code",
    nativeSessionId: SESSION,
    callOrigin: undefined
  },
  {
    name: "a call that names another client has no Claude identity, even with a Claude environment",
    envSessionId: SESSION,
    meta: OTHER_INFO,
    origin: ORIGIN,
    client: undefined,
    nativeSessionId: undefined,
    callOrigin: undefined
  },
  {
    name: "a call with no environment session and no thread has no identity",
    envSessionId: undefined,
    meta: undefined,
    origin: ORIGIN,
    client: undefined,
    nativeSessionId: undefined,
    callOrigin: undefined
  },
  {
    name: "a Codex call with a thread and no environment session is a Codex identity without origin",
    envSessionId: undefined,
    meta: { threadId: THREAD },
    origin: ORIGIN,
    client: "codex",
    nativeSessionId: THREAD,
    callOrigin: undefined
  },
  {
    name: "a Codex call whose thread equals the environment and which names another client stays Codex",
    envSessionId: THREAD,
    meta: { threadId: THREAD, ...OTHER_INFO },
    origin: ORIGIN,
    client: "codex",
    nativeSessionId: THREAD,
    callOrigin: undefined
  },
  {
    name: "a Codex call whose thread differs from the environment session is refused",
    envSessionId: SESSION,
    meta: { threadId: THREAD },
    origin: ORIGIN,
    client: undefined,
    nativeSessionId: undefined,
    callOrigin: undefined
  }
];

for (const row of IDENTITY_ROWS) {
  test(`call identity: ${row.name}`, () => {
    const call: CallIdentity | undefined = resolveCallIdentity({
      pid: 300,
      ppid: 100,
      hostId: "host-1",
      envSessionId: row.envSessionId,
      meta: row.meta,
      origin: row.origin
    });
    assert.equal(call?.client, row.client);
    assert.equal(call?.nativeSessionId, row.nativeSessionId);
    assert.equal(call?.origin, row.callOrigin);
  });
}

test("call fields: the origin of a use is sent beside the identity, and a Codex call sends none", () => {
  const claude = resolveCallIdentity({
    pid: 300,
    ppid: 100,
    hostId: "host-1",
    envSessionId: SESSION,
    meta: undefined,
    origin: ORIGIN
  });
  const codex = resolveCallIdentity({
    pid: 300,
    ppid: 100,
    hostId: "host-1",
    envSessionId: undefined,
    meta: { threadId: THREAD },
    origin: ORIGIN
  });
  assert.ok(claude !== undefined);
  assert.ok(codex !== undefined);
  assert.deepEqual(fieldsOf(claude, { state: "lost" }), {
    client: "claude-code",
    nativeSessionId: SESSION,
    pid: 300,
    ppid: 100,
    hostId: "host-1",
    origin: { state: "lost" }
  });
  assert.deepEqual(fieldsOf(codex), {
    client: "codex",
    nativeSessionId: THREAD,
    pid: 300,
    ppid: 100,
    hostId: "host-1"
  });
});
