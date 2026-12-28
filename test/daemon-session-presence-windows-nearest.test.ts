import assert from "node:assert/strict";
import test from "node:test";
import type { ChainReading } from "../src/core/client-ancestor.js";
import {
  createSessionPresence,
  type ObservedIdentity
} from "../src/daemon/presence.js";

/**
 * The Windows identity of a captured origin, checked against the process tree as well as the listing. The listing is
 * cached, so a process can end and its pid can go to another Claude while a call is in transit. The listed start must
 * follow the OS start by at least 1 ms, and then one nearest read must still find the origin itself.
 */
const HOST = "host-1";
const SESSION_A = "11111111-1111-4111-8111-111111111111";
const SESSION_B = "22222222-2222-4222-8222-222222222222";
const MCP_PID = 300;
const OUTER_PID = 100;
const OS_START = "500";

function entry(pid: number, startedAt: number, sessionId: string): object {
  return { pid, startedAt, sessionId, status: "idle" };
}

function listing(...entries: object[]): () => Promise<string> {
  const output = JSON.stringify(entries);
  return async () => output;
}

/** The tree of the MCP pid: its direct parent is the Claude process with the given pid and start. */
function treeOf(pid: number, start: number): ChainReading {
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
      {
        pid,
        ppid: 1,
        start: { kind: "epoch", ms: start },
        kind: "claude"
      }
    ]
  };
}

const NO_CLAUDE_TREE: ChainReading = {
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

const UNAVAILABLE_TREE: ChainReading = {
  status: "unavailable",
  reason: "command_failed"
};

/** Each call of the chain port answers the next reading; the last reading repeats. It counts its calls. */
function countedTree(readings: ChainReading[]): {
  port: (pid: number) => Promise<ChainReading>;
  calls: () => number;
} {
  let index = 0;
  let calls = 0;
  return {
    port: async () => {
      calls += 1;
      const reading = readings[Math.min(index, readings.length - 1)];
      index += 1;
      return reading;
    },
    calls: () => calls
  };
}

type Row = {
  name: string;
  listed: object[];
  trees: ChainReading[];
  /** The session the identity takes: the listed one when the process is verified, else the MCP's own. */
  session: string;
  /** The verified start instant, or undefined for an unverified identity. */
  startedAt: number | undefined;
  /** How many process tree reads the identity costs. */
  reads: number;
};

const ROWS: Row[] = [
  {
    name: "a delayed request: the pid of the origin now lists another session and start, and its tree has another start",
    listed: [entry(OUTER_PID, 9_000, SESSION_B)],
    trees: [treeOf(OUTER_PID, 700)],
    session: SESSION_A,
    startedAt: undefined,
    reads: 1
  },
  {
    name: "the same listing, and the tree of the MCP pid has no Claude process",
    listed: [entry(OUTER_PID, 9_000, SESSION_B)],
    trees: [NO_CLAUDE_TREE],
    session: SESSION_A,
    startedAt: undefined,
    reads: 1
  },
  {
    name: "the same listing, and the tree reader is unavailable",
    listed: [entry(OUTER_PID, 9_000, SESSION_B)],
    trees: [UNAVAILABLE_TREE],
    session: SESSION_A,
    startedAt: undefined,
    reads: 1
  },
  {
    name: "the same instance with a legitimate gap between its OS start and its listed start is verified with one tree read",
    listed: [entry(OUTER_PID, 1_000, SESSION_B)],
    trees: [treeOf(OUTER_PID, 500)],
    session: SESSION_B,
    startedAt: 1_000,
    reads: 1
  },
  {
    name: "a listed start that does not follow the OS start by 1 ms is unverified without a tree read",
    listed: [entry(OUTER_PID, 500, SESSION_B)],
    trees: [treeOf(OUTER_PID, 500)],
    session: SESSION_A,
    startedAt: undefined,
    reads: 0
  },
  {
    name: "a process that is not listed is unverified without a tree read",
    listed: [],
    trees: [treeOf(OUTER_PID, 500)],
    session: SESSION_A,
    startedAt: undefined,
    reads: 0
  }
];

for (const row of ROWS) {
  test(`session presence, Windows origin: ${row.name}`, async () => {
    const tree = countedTree(row.trees);
    const presence = createSessionPresence({
      platform: "win32",
      hostId: HOST,
      now: () => 1_000,
      runAgents: listing(...row.listed),
      readClientChain: tree.port
    });
    const identity: ObservedIdentity = {
      client: "claude-code",
      nativeSessionId: SESSION_A,
      pid: MCP_PID,
      ppid: OUTER_PID,
      hostId: HOST,
      origin: { state: "captured", pid: OUTER_PID, start: OS_START }
    };
    const resolved = await presence.resolveIdentity(identity);
    assert.equal(resolved.nativeSessionId, row.session);
    assert.equal(resolved.clientStartedAt, row.startedAt);
    assert.equal(tree.calls(), row.reads);
  });
}
