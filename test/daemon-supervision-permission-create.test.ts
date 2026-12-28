import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChainReading } from "../src/core/client-ancestor.js";
import { send } from "./daemon-session-http-fixtures.js";
import { supervisedThread } from "./daemon-supervision-fixtures.js";
import {
  MCP_PID,
  RUN,
  seedBinding,
  TARGET_BY_STATE,
  TURN_CHAIN,
  TURN_OS_START,
  TURN_PID,
  turnPresence,
  VALID_BODY,
  runnerOf
} from "./daemon-supervision-permission-fixtures.js";

/**
 * The create route judges the MCP process by the nearest Claude above it, read by the daemon, and by the origin the
 * MCP sent. The run must be live, and its slot binding is checked by the route's other tests.
 */
type CreateRow = {
  name: string;
  state: "live" | "absent";
  chain: ChainReading;
  body: Record<string, unknown>;
  status: number;
};

const OTHER_CLAUDE_CHAIN: ChainReading = {
  status: "available",
  end: "root",
  links: [
    {
      pid: MCP_PID,
      ppid: TURN_PID,
      start: { kind: "epoch", ms: 3_000 },
      kind: "other"
    },
    {
      pid: TURN_PID,
      ppid: 1,
      start: { kind: "epoch", ms: 500 },
      kind: "other"
    },
    { pid: 7777, ppid: 1, start: { kind: "epoch", ms: 400 }, kind: "claude" }
  ]
};

const NO_CLAUDE_CHAIN: ChainReading = {
  status: "available",
  end: "root",
  links: [
    {
      pid: MCP_PID,
      ppid: 0,
      start: { kind: "epoch", ms: 3_000 },
      kind: "other"
    }
  ]
};

const CREATE_ROWS: CreateRow[] = [
  {
    name: "a run that is not live is 404",
    state: "absent",
    chain: TURN_CHAIN,
    body: VALID_BODY,
    status: 404
  },
  {
    name: "a Claude above the MCP process that is not the turn is 403",
    state: "live",
    chain: OTHER_CLAUDE_CHAIN,
    body: VALID_BODY,
    status: 403
  },
  {
    name: "a chain with no Claude above the MCP process is 403",
    state: "live",
    chain: NO_CLAUDE_CHAIN,
    body: VALID_BODY,
    status: 403
  },
  {
    name: "an unavailable chain is 403",
    state: "live",
    chain: { status: "unavailable", reason: "command_failed" },
    body: VALID_BODY,
    status: 403
  },
  {
    name: "the turn's own Claude is accepted with no origin field",
    state: "live",
    chain: TURN_CHAIN,
    body: VALID_BODY,
    status: 201
  },
  {
    name: "a captured origin naming the turn's Claude is accepted",
    state: "live",
    chain: TURN_CHAIN,
    body: {
      ...VALID_BODY,
      origin: { state: "captured", pid: TURN_PID, start: TURN_OS_START }
    },
    status: 201
  },
  {
    name: "a lost origin is 403",
    state: "live",
    chain: TURN_CHAIN,
    body: { ...VALID_BODY, origin: { state: "lost" } },
    status: 403
  },
  {
    name: "an unavailable origin is 403",
    state: "live",
    chain: TURN_CHAIN,
    body: {
      ...VALID_BODY,
      origin: { state: "unavailable", reason: "chain_undecidable" }
    },
    status: 403
  },
  {
    name: "a captured origin naming another pid is 403",
    state: "live",
    chain: TURN_CHAIN,
    body: {
      ...VALID_BODY,
      origin: { state: "captured", pid: 7777, start: TURN_OS_START }
    },
    status: 403
  },
  {
    name: "a body without the tool use id is 400",
    state: "live",
    chain: TURN_CHAIN,
    body: { pid: MCP_PID, ppid: TURN_PID, toolName: "Write", input: {} },
    status: 400
  }
];

for (const row of CREATE_ROWS) {
  test(`supervision permissions route: create, ${row.name}`, async (t) => {
    const thread = await supervisedThread(t, {
      supervision: {
        runner: runnerOf(() => TARGET_BY_STATE[row.state](thread))
      },
      presence: turnPresence(row.chain)
    });
    await seedBinding(thread);
    const reply = await send(
      thread.daemon.baseUrl,
      "POST",
      `/api/supervision/runs/${RUN}/permissions`,
      row.body
    );
    assert.equal(reply.status, row.status);
  });
}
