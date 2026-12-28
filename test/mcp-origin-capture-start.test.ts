import assert from "node:assert/strict";
import test from "node:test";
import { CHAIN_TIMEOUT_MS } from "../src/core/client-chain-os.js";
import {
  CALL_TIMEOUT_MS,
  CREATE_TIMEOUT_MS
} from "../src/mcp/permission-tool.js";
import { hasClaudeSession } from "../src/mcp/session-identity.js";

const CAPTURE_ROWS: Array<[string, NodeJS.ProcessEnv, boolean]> = [
  [
    "a non-blank Claude session starts the capture at startup",
    { CLAUDE_CODE_SESSION_ID: "3f2a9c1e" },
    true
  ],
  [
    "a blank Claude session does not start it",
    { CLAUDE_CODE_SESSION_ID: "   " },
    false
  ],
  [
    "an empty Claude session does not start it",
    { CLAUDE_CODE_SESSION_ID: "" },
    false
  ],
  [
    "no Claude session, as for a Codex MCP, starts no process read",
    { CODEX_THREAD_ID: "thread-1" },
    false
  ]
];

for (const [name, env, expected] of CAPTURE_ROWS) {
  test(`MCP origin capture at startup: ${name}`, () => {
    assert.equal(hasClaudeSession(env), expected);
  });
}

// The daemon reads the chain and the agents list; the worst case is three chain-sized reads, so a create call must
// outlast them, while a poll stays short.
const TIMEOUT_ROWS: Array<[string, boolean]> = [
  [
    "a create call outlasts three chain reads, the daemon's worst case",
    CREATE_TIMEOUT_MS > 3 * CHAIN_TIMEOUT_MS
  ],
  ["a poll is shorter than a create call", CALL_TIMEOUT_MS < CREATE_TIMEOUT_MS]
];

for (const [name, expected] of TIMEOUT_ROWS) {
  test(`permission call limits: ${name}`, () => {
    assert.equal(expected, true);
  });
}
