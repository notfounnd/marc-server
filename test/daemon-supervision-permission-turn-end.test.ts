import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { test } from "node:test";
import { STOP_GRACE_MS } from "../src/core/activation-turn-timeout.js";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import type { ChainLink } from "../src/core/client-ancestor.js";
import type { ChainPort } from "../src/core/client-chain-os.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import {
  DENY,
  denyWith,
  type PermissionDecision
} from "../src/core/supervision-permissions.js";
import {
  OS_PROCESS_TABLE,
  type ProcessTablePort
} from "../src/daemon/process-table-os.js";
import {
  permissionDecisionOf,
  type PermissionDeps,
  type PromptInput
} from "../src/mcp/permission-tool.js";
import { TOKEN } from "./daemon-session-http-fixtures.js";
import {
  advance,
  cardAction,
  cardFor,
  fakeClient,
  mention,
  stopFileOf,
  turnThread,
  waitForCards,
  type TurnThread
} from "./daemon-supervision-turn-fixtures.js";

/** The MCP process of the turn: a direct child of the turn's process, listed by the operating system table. */
const MCP_PID = 987654;
const PROMPT: PromptInput = {
  tool_name: "Write",
  input: { file_path: "a.txt", content: "A" },
  tool_use_id: "toolu_turn_end"
};

/** The operating system's table, with the MCP process added as a child of the turn. */
function tableOfTurn(turnPid: () => number): ProcessTablePort {
  // The table read is either unavailable, passed on as it is, or available, with the MCP process added as a child.
  const WITH_MCP_BY_STATUS: Record<
    ProcessTableRead["status"],
    (read: ProcessTableRead) => ProcessTableRead
  > = {
    unavailable: (read) => read,
    available: (read) => {
      const available = read as Extract<
        ProcessTableRead,
        { status: "available" }
      >;
      return {
        status: "available",
        rows: [...available.rows, { pid: MCP_PID, ppid: turnPid() }]
      };
    }
  };
  return {
    list: async (): Promise<ProcessTableRead> => {
      const read = await OS_PROCESS_TABLE.list();
      return WITH_MCP_BY_STATUS[read.status](read);
    }
  };
}

/** The start instant the turn's Claude reports on its chain, the value its OS start is recorded from. */
const TURN_START_MS = 1_700_000_000_000;

/** The daemon's chain reads: the MCP process runs under the turn's Claude, and the turn is a Claude with a fixed start. */
function chainOfTurn(turnPid: () => number): ChainPort {
  return async (pid) => {
    const turn = turnPid();
    const turnLink: ChainLink = {
      pid: turn,
      ppid: 1,
      start: { kind: "epoch", ms: TURN_START_MS },
      kind: "claude"
    };
    const mcpLink: ChainLink = {
      pid: MCP_PID,
      ppid: turn,
      start: { kind: "epoch", ms: TURN_START_MS + 1_000 },
      kind: "other"
    };
    const LINKS_OF: Record<string, ChainLink[]> = {
      [String(MCP_PID)]: [mcpLink, turnLink]
    };
    return {
      status: "available",
      end: "root",
      links: LINKS_OF[String(pid)] ?? [{ ...turnLink, pid }]
    };
  };
}

function deadlineOf(record: SupervisionRecord): number {
  return Date.parse(record.turn?.deadlineAt ?? "");
}

function terminalWith(messageId: string, status: string) {
  return (cards: SupervisionRecord[]) =>
    cards.some(
      (card) => card.messageId === messageId && card.status === status
    );
}

/** Approves a mention and waits until its turn runs, so the card carries the turn's pid and run id. */
async function runningTurn(
  thread: TurnThread,
  messageId: string
): Promise<SupervisionRecord> {
  await cardAction(thread, "approve", messageId);
  const records = await waitForCards(thread, (cards) =>
    cards.some(
      (card) =>
        card.messageId === messageId &&
        card.status === "running" &&
        card.turn?.pid !== undefined
    )
  );
  return cardFor(records, messageId);
}

/** A promise the test awaits, and the function that settles it. */
function signal(): { promise: Promise<void>; raise: () => void } {
  let raise: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    raise = resolve;
  });
  return { promise, raise };
}

/**
 * The tool's own deps: its run from the environment, the daemon, and the poll pacing. The tool calls `sleep` after each
 * poll that finds no decision, which is after its request is on the daemon: `onPoll` reports that point, and the pause
 * itself is not needed, so it returns at once and the poll goes on until the turn ends.
 */
function toolDeps(
  thread: TurnThread,
  runId: string,
  turnPid: number,
  onPoll: () => void
): PermissionDeps {
  return {
    env: { MARC_SUPERVISOR_RUN_ID: runId },
    connection: { daemonUrl: thread.daemon.baseUrl, token: TOKEN },
    pid: MCP_PID,
    ppid: turnPid,
    fetch: globalThis.fetch,
    now: () => Date.now(),
    sleep: () => {
      onPoll();
      return Promise.resolve();
    },
    timeoutMs: 600_000,
    pollMs: 25
  };
}

/** How each turn ends while its request is open. Each ending is the whole of what the test does. */
const ENDINGS: Record<
  "stop" | "deadline",
  (
    thread: TurnThread,
    card: SupervisionRecord,
    messageId: string
  ) => Promise<void>
> = {
  stop: async (thread, _card, messageId) => {
    await fs.writeFile(stopFileOf(thread), "", "utf8");
    await waitForCards(thread, terminalWith(messageId, "done"));
  },
  deadline: async (thread, card, messageId) => {
    advance(thread.clock, deadlineOf(card) - thread.clock.ms);
    advance(thread.clock, STOP_GRACE_MS);
    await waitForCards(thread, terminalWith(messageId, "failed"));
  }
};

type EndRow = {
  name: string;
  scenario: "obey" | "ignore";
  end: "stop" | "deadline";
  message: PermissionDecision;
};

const END_ROWS: EndRow[] = [
  {
    name: "a turn that ends normally denies its open request as not a supervised turn",
    scenario: "obey",
    end: "stop",
    message: denyWith(DENY.notSupervised)
  },
  {
    name: "a turn killed at its deadline denies its open request as timeout, and the kill changes nothing",
    scenario: "ignore",
    end: "deadline",
    message: denyWith(DENY.timeout)
  }
];

for (const row of END_ROWS) {
  test(`permission request of a supervised turn: ${row.name}`, async (t) => {
    let turnPid = -1;
    const thread = await turnThread(
      t,
      "production",
      tableOfTurn(() => turnPid),
      chainOfTurn(() => turnPid)
    );
    fakeClient(thread, row.scenario, "0.001");
    const messageId = await mention(thread);
    const card = await runningTurn(thread, messageId);
    turnPid = card.turn?.pid ?? -1;
    const runId = card.runId ?? "";
    assert.ok(runId !== "" && turnPid > 0, "the turn must be running");
    const requestOpen = signal();
    const decision = permissionDecisionOf(
      PROMPT,
      toolDeps(thread, runId, turnPid, requestOpen.raise)
    );
    await requestOpen.promise;
    await ENDINGS[row.end](thread, card, messageId);
    assert.deepStrictEqual(await decision, row.message);
  });
}
