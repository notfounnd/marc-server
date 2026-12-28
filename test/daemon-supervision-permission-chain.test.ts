import assert from "node:assert/strict";
import test from "node:test";
import type { ChainLink, ChainReading } from "../src/core/client-ancestor.js";
import type { OriginWire } from "../src/core/client-origin-wire.js";
import { send } from "./daemon-session-http-fixtures.js";
import { supervisedThread } from "./daemon-supervision-fixtures.js";
import {
  MCP_PID,
  RUN,
  TURN_CHAIN,
  TURN_OS_START,
  TURN_PID,
  VALID_BODY,
  runnerOf,
  seedBinding,
  targetOf
} from "./daemon-supervision-permission-fixtures.js";

/**
 * The claim of a permission request is the nearest Claude above the MCP pid, read by the daemon: it must be the turn's
 * process with the turn's OS start, and an origin the MCP sent must name that same process. No parent is assumed.
 */
const INNER_PID = 6000;
const WRAPPER_PID = 4300;
const TURN_TOKEN = "boot-7f3a:500";
const MCP_TOKEN = "boot-7f3a:3000";

function epochLink(
  pid: number,
  ppid: number,
  ms: number,
  kind: ChainLink["kind"]
): ChainLink {
  return { pid, ppid, start: { kind: "epoch", ms }, kind };
}

function chainOf(...links: ChainLink[]): ChainReading {
  return { status: "available", end: "root", links };
}

const WRAPPED_CHAIN = chainOf(
  epochLink(MCP_PID, WRAPPER_PID, 3_000, "other"),
  epochLink(WRAPPER_PID, TURN_PID, 2_000, "other"),
  epochLink(TURN_PID, 1, 500, "claude")
);

const INNER_CHAIN = chainOf(
  epochLink(MCP_PID, INNER_PID, 3_000, "other"),
  epochLink(INNER_PID, TURN_PID, 600, "claude"),
  epochLink(TURN_PID, 1, 500, "claude")
);

const UNKNOWN_MIDDLE_CHAIN = chainOf(
  epochLink(MCP_PID, WRAPPER_PID, 3_000, "other"),
  epochLink(WRAPPER_PID, TURN_PID, 2_000, "unknown"),
  epochLink(TURN_PID, 1, 500, "claude")
);

const NO_CLAUDE_CHAIN = chainOf(epochLink(MCP_PID, 0, 3_000, "other"));

const LINUX_TURN_CHAIN: ChainReading = {
  status: "available",
  end: "root",
  links: [
    {
      pid: MCP_PID,
      ppid: TURN_PID,
      start: { kind: "token", token: MCP_TOKEN },
      kind: "other"
    },
    {
      pid: TURN_PID,
      ppid: 1,
      start: { kind: "token", token: TURN_TOKEN },
      kind: "claude"
    }
  ]
};

const TURN_LISTED = JSON.stringify([
  { pid: TURN_PID, startedAt: 1_000, sessionId: "session-turn", status: "idle" }
]);
const LISTED_AT_OS_START = JSON.stringify([
  { pid: TURN_PID, startedAt: 500, sessionId: "session-turn", status: "idle" }
]);

type ClaimRow = {
  name: string;
  platform: NodeJS.Platform;
  chain: ChainReading;
  agents: string;
  /** The turn's listed start instant, when the run recorded one. */
  startedAt: number | undefined;
  /** The turn's OS start recorded right after its spawn, when it was recorded. */
  osStartedAt: string | undefined;
  origin: OriginWire | undefined;
  status: number;
};

const TURN_ORIGIN: OriginWire = {
  state: "captured",
  pid: TURN_PID,
  start: TURN_OS_START
};

const CLAIM_ROWS: ClaimRow[] = [
  {
    name: "the turn's own Claude, its recorded OS start and a captured origin of it, is accepted",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: TURN_ORIGIN,
    status: 201
  },
  {
    name: "an older MCP with no origin field is judged by the daemon's read alone",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: undefined,
    status: 201
  },
  {
    name: "a wrapper between the MCP process and the turn is accepted",
    platform: "win32",
    chain: WRAPPED_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: TURN_ORIGIN,
    status: 201
  },
  {
    name: "an inner Claude that inherits the run id is refused, even when it names itself",
    platform: "win32",
    chain: INNER_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: { state: "captured", pid: INNER_PID, start: "600" },
    status: 403
  },
  {
    name: "an inner Claude is refused when the MCP sent the outer origin",
    platform: "win32",
    chain: INNER_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: TURN_ORIGIN,
    status: 403
  },
  {
    name: "a middle process of unknown kind stops the climb and is refused",
    platform: "win32",
    chain: UNKNOWN_MIDDLE_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: TURN_ORIGIN,
    status: 403
  },
  {
    name: "a recorded OS start one millisecond off the nearest Claude is refused",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: "501",
    origin: TURN_ORIGIN,
    status: 403
  },
  {
    name: "a chain with no Claude above the MCP process is refused",
    platform: "win32",
    chain: NO_CLAUDE_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: undefined,
    status: 403
  },
  {
    name: "a lost origin is refused even when the nearest Claude is the turn",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: { state: "lost" },
    status: 403
  },
  {
    name: "an unavailable origin is refused even when the nearest Claude is the turn",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: 1_000,
    osStartedAt: TURN_OS_START,
    origin: { state: "unavailable", reason: "chain_undecidable" },
    status: 403
  },
  {
    name: "a Windows turn without a recorded start passes when its listed start follows the OS start by 1 ms",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: undefined,
    osStartedAt: undefined,
    origin: TURN_ORIGIN,
    status: 201
  },
  {
    name: "a Windows turn without a recorded start is refused when its listed start is not after the OS start",
    platform: "win32",
    chain: TURN_CHAIN,
    agents: LISTED_AT_OS_START,
    startedAt: undefined,
    osStartedAt: undefined,
    origin: TURN_ORIGIN,
    status: 403
  },
  {
    name: "a Linux turn without a recorded start is refused",
    platform: "linux",
    chain: LINUX_TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: undefined,
    osStartedAt: undefined,
    origin: { state: "captured", pid: TURN_PID, start: TURN_TOKEN },
    status: 403
  },
  {
    name: "a Linux turn with its recorded start token and a captured origin of it is accepted",
    platform: "linux",
    chain: LINUX_TURN_CHAIN,
    agents: TURN_LISTED,
    startedAt: undefined,
    osStartedAt: TURN_TOKEN,
    origin: { state: "captured", pid: TURN_PID, start: TURN_TOKEN },
    status: 201
  }
];

for (const row of CLAIM_ROWS) {
  test(`supervision permissions, claim: ${row.name}`, async (t) => {
    const thread = await supervisedThread(t, {
      supervision: {
        runner: runnerOf(() => ({
          ...targetOf(thread),
          startedAt: row.startedAt,
          osStartedAt: row.osStartedAt
        }))
      },
      presence: {
        platform: row.platform,
        runAgents: async () => row.agents,
        readClientChain: async () => row.chain
      }
    });
    await seedBinding(thread);
    const reply = await send(
      thread.daemon.baseUrl,
      "POST",
      `/api/supervision/runs/${RUN}/permissions`,
      { ...VALID_BODY, origin: row.origin }
    );
    assert.equal(reply.status, row.status);
  });
}
