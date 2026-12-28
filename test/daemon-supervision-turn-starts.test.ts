import assert from "node:assert/strict";
import test from "node:test";
import type { ChainReading } from "../src/core/client-ancestor.js";
import type { ChainPort } from "../src/core/client-chain-os.js";
import {
  osStartOfTurn,
  readTurnStarts,
  type ChildHandle
} from "../src/daemon/supervision-turn-helpers.js";
import { entry, live, SESSION_A, STARTED } from "./daemon-session-fixtures.js";

const PID = 4242;

function readingOf(pid: number): ChainReading {
  return {
    status: "available",
    links: [
      {
        pid,
        ppid: 1,
        start: { kind: "epoch", ms: STARTED },
        kind: "claude"
      }
    ],
    end: "root"
  };
}

type Row = {
  name: string;
  exitBefore: number | null;
  exitDuring: number | null;
  expected: string | undefined;
};

const ROWS: Row[] = [
  {
    name: "a child open before and after the read keeps its OS start",
    exitBefore: null,
    exitDuring: null,
    expected: String(STARTED)
  },
  {
    name: "a child that exited before the read has no OS start",
    exitBefore: 0,
    exitDuring: 0,
    expected: undefined
  },
  {
    name: "a child that exits during the read has no OS start",
    exitBefore: null,
    exitDuring: 1,
    expected: undefined
  }
];

for (const row of ROWS) {
  test(`turn OS start: ${row.name}`, async () => {
    const child: { exitCode: number | null; signalCode: null } = {
      exitCode: row.exitBefore,
      signalCode: null
    };
    const chain: ChainPort = async (pid) => {
      child.exitCode = row.exitDuring;
      return readingOf(pid);
    };
    assert.equal(await osStartOfTurn(child, PID, chain), row.expected);
  });
}

/** A promise that a test resolves from inside another read, to show that two reads are running at the same time. */
function signalOf(): { wait: Promise<void>; send: () => void } {
  let send: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    send = () => resolve();
  });
  return { wait, send: () => send() };
}

test(
  "turn starts: the listing and the OS read are started together, so neither waits for the other",
  { timeout: 5_000 },
  async () => {
    const chainStarted = signalOf();
    const presence = {
      agents: async () => {
        await chainStarted.wait;
        return live([entry(PID, SESSION_A, STARTED)]);
      },
      clientChain: async (pid: number) => {
        chainStarted.send();
        return readingOf(pid);
      }
    };
    const open: ChildHandle = { exitCode: null, signalCode: null };
    const starts = await readTurnStarts(presence, open, PID);
    assert.deepEqual(starts, {
      listed: STARTED,
      osStartedAt: String(STARTED)
    });
  }
);
