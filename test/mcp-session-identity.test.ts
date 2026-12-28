import assert from "node:assert/strict";
import test from "node:test";
import { IDENTIFIED_LEASE_TTL_MS } from "../src/core/client-identity.js";
import { createSessionIdentity } from "../src/mcp/session-identity.js";

const NOW_ISO = "2026-11-03T12:00:00.000Z";
const base = { pid: 200, ppid: 100, hostId: "host-a", now: () => NOW_ISO };

/** A UUID version 7 thread, as the Codex probes recorded it. */
const FIRST_THREAD = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const SECOND_THREAD = "01a1db97-ef96-75b0-b0f4-c37202718dae";

const CLAUDE_CALL_ROWS: Array<{
  name: string;
  env: NodeJS.ProcessEnv;
  /** The call's fields without its origin. An absent call has none. */
  expected: Record<string, unknown>;
}> = [
  {
    name: "a session in the environment is the Claude Code identity of a call with no thread",
    env: { CLAUDE_CODE_SESSION_ID: " 1111 " },
    expected: {
      client: "claude-code",
      nativeSessionId: "1111",
      pid: 200,
      ppid: 100,
      hostId: "host-a"
    }
  },
  {
    name: "a blank session is absent",
    env: { CLAUDE_CODE_SESSION_ID: "   " },
    expected: {}
  },
  {
    name: "a missing session is absent",
    env: {},
    expected: {}
  }
];

/** The call's fields without its process origin, which the origin tests judge. An absent call has no fields. */
function fieldsWithoutOrigin(
  call: object | undefined
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(call ?? {}).filter(([key]) => key !== "origin")
  );
}

for (const row of CLAUDE_CALL_ROWS) {
  test(`session identity: ${row.name}`, () => {
    const identity = createSessionIdentity({ env: row.env, ...base });
    assert.deepEqual(
      fieldsWithoutOrigin(identity.callOf(undefined)),
      row.expected
    );
  });
}

test("each call resolves its own thread, and the process keeps one association per session", () => {
  const identity = createSessionIdentity({ env: {}, ...base });
  const first = identity.callOf({ threadId: FIRST_THREAD });
  const second = identity.callOf({ threadId: SECOND_THREAD });
  assert.equal(first?.nativeSessionId, FIRST_THREAD);
  assert.equal(second?.nativeSessionId, SECOND_THREAD);
  assert.equal(identity.heartbeatFields().associations.length, 2);
});

test("a call whose thread is malformed is no identity and records nothing", () => {
  const identity = createSessionIdentity({ env: {}, ...base });
  assert.equal(identity.callOf({ threadId: "not-a-uuid" }), undefined);
  assert.deepEqual(identity.heartbeatFields().associations, []);
});

test("onIdentified runs once per native session, not once per call", () => {
  const identity = createSessionIdentity({ env: {}, ...base });
  const calls: string[] = [];
  const stop = identity.onIdentified(() => calls.push("identified"));
  identity.callOf({ threadId: FIRST_THREAD });
  identity.callOf({ threadId: FIRST_THREAD });
  identity.callOf({ threadId: SECOND_THREAD });
  stop();
  identity.callOf({ threadId: SECOND_THREAD });
  assert.deepEqual(calls, ["identified", "identified"]);
});

/** A clock the test moves by hand, so each call and heartbeat reads the instant it names. */
function clockedIdentity(env: NodeJS.ProcessEnv): {
  identity: ReturnType<typeof createSessionIdentity>;
  at: (ms: number) => void;
} {
  let clock = Date.parse(NOW_ISO);
  const identity = createSessionIdentity({
    env,
    pid: 200,
    ppid: 100,
    hostId: "host-a",
    now: () => new Date(clock).toISOString()
  });
  return {
    identity,
    at: (ms) => {
      clock = ms;
    }
  };
}

const T0 = Date.parse(NOW_ISO);
const LATER = [T0 + 5_000, T0 + 9_000];

test("the heartbeat carries each session's first and last identified call", () => {
  const { identity, at } = clockedIdentity({});
  at(T0);
  identity.callOf({ threadId: FIRST_THREAD });
  at(LATER[0]);
  identity.callOf({ threadId: SECOND_THREAD });
  at(LATER[1]);
  identity.callOf({ threadId: FIRST_THREAD });
  assert.deepEqual(identity.heartbeatFields(), {
    pid: 200,
    ppid: 100,
    hostId: "host-a",
    associations: [
      {
        client: "codex",
        nativeSessionId: FIRST_THREAD,
        identifiedAt: new Date(T0).toISOString(),
        lastCallAt: new Date(LATER[1]).toISOString()
      },
      {
        client: "codex",
        nativeSessionId: SECOND_THREAD,
        identifiedAt: new Date(LATER[0]).toISOString(),
        lastCallAt: new Date(LATER[0]).toISOString()
      }
    ]
  });
});

test("a Codex association whose lease lapsed is no longer sent", () => {
  const { identity, at } = clockedIdentity({});
  at(T0);
  identity.callOf({ threadId: FIRST_THREAD });
  at(T0 + IDENTIFIED_LEASE_TTL_MS - 1);
  assert.deepEqual(
    identity
      .heartbeatFields()
      .associations.map((entry) => entry.nativeSessionId),
    [FIRST_THREAD]
  );
  at(T0 + IDENTIFIED_LEASE_TTL_MS);
  assert.deepEqual(identity.heartbeatFields().associations, []);
});

test("a Claude Code association is kept past the window, because its heartbeat renews its lease", () => {
  const { identity, at } = clockedIdentity({ CLAUDE_CODE_SESSION_ID: "1111" });
  at(T0);
  identity.callOf(undefined);
  at(T0 + 10 * IDENTIFIED_LEASE_TTL_MS);
  assert.deepEqual(
    identity
      .heartbeatFields()
      .associations.map((entry) => [entry.client, entry.nativeSessionId]),
    [["claude-code", "1111"]]
  );
});

test("the heartbeat never carries a token, and a copy cannot change the process state", () => {
  const identity = createSessionIdentity({
    env: { CLAUDE_CODE_SESSION_ID: "1111", MARC_TOKEN: "secret" },
    ...base
  });
  identity.callOf(undefined);
  const copy = identity.heartbeatFields();
  copy.associations.length = 0;
  assert.deepEqual(identity.heartbeatFields(), {
    pid: 200,
    ppid: 100,
    hostId: "host-a",
    associations: [
      {
        client: "claude-code",
        nativeSessionId: "1111",
        identifiedAt: NOW_ISO,
        lastCallAt: NOW_ISO
      }
    ]
  });
});
