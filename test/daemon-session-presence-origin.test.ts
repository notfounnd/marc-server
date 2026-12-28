import assert from "node:assert/strict";
import test from "node:test";
import type { ChainReading, LinkStart } from "../src/core/client-ancestor.js";
import type { OriginWire } from "../src/core/client-origin-wire.js";
import {
  createSessionPresence,
  type ObservedIdentity
} from "../src/daemon/presence.js";

/**
 * The Claude Code identity of an observed MCP process, by its origin. The listed process must be the origin's pid. On
 * Windows the listed start must follow the OS start by at least 1 ms and one tree read must still find the origin; on
 * Linux and macOS the nearest Claude must be the
 * origin in two chain reads around a fresh listing. Lost or unavailable origins never fall back to the parent.
 */
const HOST = "host-1";
const SESSION_A = "11111111-1111-4111-8111-111111111111";
const SESSION_B = "22222222-2222-4222-8222-222222222222";
const MCP_PID = 300;
const OUTER_PID = 100;
const INNER_PID = 200;
const WIN_OS_START = "500";
const WIN_LISTED = 1_000;
const LIN_OS_START = "boot-9:500";

const LISTED_OUTER = {
  pid: OUTER_PID,
  startedAt: WIN_LISTED,
  sessionId: SESSION_A,
  status: "idle"
};

function listing(...entries: object[]): () => Promise<string> {
  const output = JSON.stringify(entries);
  return async () => output;
}

/** How each platform's start text becomes a link start: epoch milliseconds on Windows, an opaque token on Linux. */
const LINK_STARTS: Record<"win32" | "linux", (start: string) => LinkStart> = {
  win32: (start) => ({ kind: "epoch", ms: Number(start) }),
  linux: (start) => ({ kind: "token", token: start })
};

/** A chain of the MCP pid whose nearest Claude is the given pid, with the given start text. */
function chainOf(
  pid: number,
  start: string,
  platform: "win32" | "linux"
): ChainReading {
  return {
    status: "available",
    end: "root",
    links: [
      {
        pid: MCP_PID,
        ppid: pid,
        start: { kind: "epoch", ms: 3_000 },
        kind: "other"
      },
      { pid, ppid: 1, start: LINK_STARTS[platform](start), kind: "claude" }
    ]
  };
}

/** Each call of the chain port answers the next reading; the last reading repeats. */
function readsOf(
  readings: ChainReading[]
): (pid: number) => Promise<ChainReading> {
  let index = 0;
  return async () => {
    const reading = readings[Math.min(index, readings.length - 1)];
    index += 1;
    return reading;
  };
}

const WIN_OUTER_CHAIN = chainOf(OUTER_PID, WIN_OS_START, "win32");
const LIN_OUTER_CHAIN = chainOf(OUTER_PID, LIN_OS_START, "linux");
const LIN_INNER_CHAIN = chainOf(INNER_PID, "boot-9:600", "linux");
const NONE_CHAIN: ChainReading = {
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

type Row = {
  name: string;
  platform: "win32" | "linux";
  agents: () => Promise<string>;
  chains: ChainReading[];
  origin: OriginWire | undefined;
  /** The session the identity takes, the listed one when the process is verified. */
  sessionId: string;
  /** The verified start instant, or undefined for an unverified identity. */
  startedAt: number | undefined;
  clientPid: number;
};

const IDENTITY_ROWS: Row[] = [
  {
    name: "Windows: a captured origin listed 1 ms after its OS start is verified, and /clear takes the listed session",
    platform: "win32",
    agents: listing({ ...LISTED_OUTER, sessionId: SESSION_B }),
    chains: [WIN_OUTER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: WIN_OS_START },
    sessionId: SESSION_B,
    startedAt: WIN_LISTED,
    clientPid: OUTER_PID
  },
  {
    name: "Windows: a listed start equal to the OS start is unverified",
    platform: "win32",
    agents: listing({ ...LISTED_OUTER, startedAt: 500 }),
    chains: [WIN_OUTER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: WIN_OS_START },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Windows: a captured origin the listing does not name is unverified",
    platform: "win32",
    agents: listing(),
    chains: [WIN_OUTER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: WIN_OS_START },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Windows: a lost origin is unverified even when the direct parent is listed",
    platform: "win32",
    agents: listing(LISTED_OUTER),
    chains: [WIN_OUTER_CHAIN],
    origin: { state: "lost" },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Windows: an unavailable origin is unverified",
    platform: "win32",
    agents: listing(LISTED_OUTER),
    chains: [WIN_OUTER_CHAIN],
    origin: { state: "unavailable", reason: "chain_undecidable" },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "no origin field (an older MCP) keeps the listed direct parent rule",
    platform: "win32",
    agents: listing(LISTED_OUTER),
    chains: [WIN_OUTER_CHAIN],
    origin: undefined,
    sessionId: SESSION_A,
    startedAt: WIN_LISTED,
    clientPid: OUTER_PID
  },
  {
    name: "Linux: the same nearest Claude in both chain reads around a fresh listing is verified",
    platform: "linux",
    agents: listing(LISTED_OUTER),
    chains: [LIN_OUTER_CHAIN, LIN_OUTER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: LIN_OS_START },
    sessionId: SESSION_A,
    startedAt: WIN_LISTED,
    clientPid: OUTER_PID
  },
  {
    name: "Linux: a nearest Claude that changes between the two chain reads is unverified",
    platform: "linux",
    agents: listing(LISTED_OUTER),
    chains: [LIN_OUTER_CHAIN, LIN_INNER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: LIN_OS_START },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Linux: a nearest Claude that is none in the second read is unverified",
    platform: "linux",
    agents: listing(LISTED_OUTER),
    chains: [LIN_OUTER_CHAIN, NONE_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: LIN_OS_START },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Linux: a captured origin the listing does not name is unverified",
    platform: "linux",
    agents: listing(),
    chains: [LIN_OUTER_CHAIN, LIN_OUTER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: LIN_OS_START },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Linux: an origin whose start token differs from the read is unverified",
    platform: "linux",
    agents: listing(LISTED_OUTER),
    chains: [LIN_OUTER_CHAIN, LIN_OUTER_CHAIN],
    origin: { state: "captured", pid: OUTER_PID, start: "boot-9:501" },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  },
  {
    name: "Linux: an inner Claude listed with its own pid and the same session is its own instance; the outer stays bound",
    platform: "linux",
    agents: listing(LISTED_OUTER, {
      ...LISTED_OUTER,
      pid: INNER_PID,
      startedAt: 2_000
    }),
    chains: [LIN_INNER_CHAIN, LIN_INNER_CHAIN],
    origin: { state: "captured", pid: INNER_PID, start: "boot-9:600" },
    sessionId: SESSION_A,
    startedAt: 2_000,
    clientPid: INNER_PID
  },
  {
    name: "Linux: a lost origin is unverified even when the direct parent is listed",
    platform: "linux",
    agents: listing(LISTED_OUTER),
    chains: [LIN_OUTER_CHAIN],
    origin: { state: "lost" },
    sessionId: SESSION_A,
    startedAt: undefined,
    clientPid: OUTER_PID
  }
];

for (const row of IDENTITY_ROWS) {
  test(`session presence identity: ${row.name}`, async () => {
    const presence = createSessionPresence({
      platform: row.platform,
      hostId: HOST,
      now: () => 1_000,
      runAgents: row.agents,
      readClientChain: readsOf(row.chains)
    });
    const identity: ObservedIdentity = {
      client: "claude-code",
      nativeSessionId: SESSION_A,
      pid: MCP_PID,
      ppid: OUTER_PID,
      hostId: HOST,
      origin: row.origin
    };
    const resolved = await presence.resolveIdentity(identity);
    assert.equal(resolved.nativeSessionId, row.sessionId);
    assert.equal(resolved.clientStartedAt, row.startedAt);
    assert.equal(resolved.clientPid, row.clientPid);
  });
}
