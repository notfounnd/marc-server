import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../src/core/process-table.js";
import { slotKey } from "../src/core/session-slots.js";
import { registerAgent } from "../src/core/workspace.js";
import type { PresenceDependencies } from "../src/daemon/presence.js";
import { ARCHITECT } from "./daemon-session-http-fixtures.js";
import {
  cardPost,
  cardsOf,
  editState,
  isoOf,
  pass,
  parseReply,
  postIn,
  stateOf,
  supervisedThread,
  type Thread
} from "./daemon-supervision-fixtures.js";
import { waitUntil } from "./wait-until.js";

/** The Codex recipient of the card: an ended binding whose slot the approve judges. */
const CODEX = "codex-approve-reads";
const SESSION = "01a1db96-2497-7a60-93c0-41f7b700bb06";
const HOST = "supervision-host";
const HOST_PID = 300;
const HOST_START = 5_000;
/** An interactive resume of the same native session, with a pid and start the host table shows. */
const RESUME_PID = 401;
const RESUME_START = 6_000;
/** Past the 2 s cache window of every presence read. */
const LATE_MS = 2_500;
const IN_FLIGHT_LIMIT_MS = 2_000;

const HOST_ROW = { pid: HOST_PID, ppid: 1, startedAt: HOST_START };
const FREE_TABLE: ProcessTableRead = { status: "available", rows: [HOST_ROW] };
const OCCUPIED_TABLE: ProcessTableRead = {
  status: "available",
  rows: [HOST_ROW, { pid: RESUME_PID, ppid: HOST_PID, startedAt: RESUME_START }]
};
const NO_RESUMES: CodexProcessesRead = { status: "available", resumes: [] };
const RESUMED: CodexProcessesRead = {
  status: "available",
  resumes: [
    { pid: RESUME_PID, startedAt: RESUME_START, nativeSessionId: SESSION }
  ]
};

type ReadKind = "agents" | "table" | "codex";
type Reads = Record<ReadKind, number>;
const NONE: Reads = { agents: 0, table: 0, codex: 0 };
const ONE_EACH: Reads = { agents: 1, table: 1, codex: 1 };
const TWO_EACH: Reads = { agents: 2, table: 2, codex: 2 };

type Readers = Pick<
  PresenceDependencies,
  "runAgents" | "readProcesses" | "readCodexProcesses"
>;
type Answers = {
  agents: Promise<string>;
  table: Promise<ProcessTableRead>;
  codex: Promise<CodexProcessesRead>;
};

/** A read that answers only when the test releases it. */
type Held<T> = { promise: Promise<T>; release: () => void };
type HeldReads = {
  agents: Held<string>;
  table: Held<ProcessTableRead>;
  codex: Held<CodexProcessesRead>;
};

function heldOf<T>(answer: T): Held<T> {
  let release: () => void = () => undefined;
  const promise = new Promise<T>((done) => {
    release = () => done(answer);
  });
  return { promise, release };
}

/** Makes every presence read wait for the test. The reads it starts keep these promises. */
function holdAll(answers: Answers): HeldReads {
  const held: HeldReads = {
    agents: heldOf("[]"),
    table: heldOf(FREE_TABLE),
    codex: heldOf(NO_RESUMES)
  };
  answers.agents = held.agents.promise;
  answers.table = held.table.promise;
  answers.codex = held.codex.promise;
  return held;
}

/** An interactive resume of the session appears on the host: the table and the command lines show it. */
function occupy(answers: Answers): void {
  answers.table = Promise.resolve(OCCUPIED_TABLE);
  answers.codex = Promise.resolve(RESUMED);
}

/** The presence readers of the daemon. They count each read that starts, and answer with what `answers` holds then. */
function presenceOf(reads: Reads, answers: Answers): Readers {
  return {
    runAgents: () => {
      reads.agents += 1;
      return answers.agents;
    },
    readProcesses: () => {
      reads.table += 1;
      return answers.table;
    },
    readCodexProcesses: () => {
      reads.codex += 1;
      return answers.codex;
    }
  };
}

type Setup = { thread: Thread; reads: Reads; answers: Answers; cardId: string };

/** A thread with a Codex recipient whose slot is free, and a card for it awaiting confirmation. */
async function codexCardThread(t: TestContext): Promise<Setup> {
  const reads: Reads = { ...NONE };
  const answers: Answers = {
    agents: Promise.resolve("[]"),
    table: Promise.resolve(FREE_TABLE),
    codex: Promise.resolve(NO_RESUMES)
  };
  const thread = await supervisedThread(t, {
    presence: presenceOf(reads, answers)
  });
  await registerAgent(thread.root, {
    id: CODEX,
    role: "architect",
    model: "gpt-6.1-sol",
    client: "codex",
    description: "Codex architect for the approve reads test."
  });
  // An ended Codex binding: its slot is free, so the card waits for confirmation and the approve judges it.
  await editState(thread, (file) => {
    const key = slotKey({
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      profile: CODEX
    });
    file.slots[key] = {
      workspaceId: thread.info.id,
      threadId: thread.threadId,
      profile: CODEX,
      client: "codex",
      nativeSessionId: SESSION,
      hostId: HOST,
      origin: "open",
      generation: 1,
      owner: {},
      boundAt: isoOf(thread.clock.ms - LATE_MS),
      endedAt: isoOf(thread.clock.ms - LATE_MS),
      conflicts: []
    };
  });
  await postIn(thread, ARCHITECT, `Please review marc://@${CODEX} now.`);
  await pass(thread);
  const card = (await cardsOf(thread)).find((item) => item.recipient === CODEX);
  assert.ok(card);
  // The reads of the set-up have expired, so the approve reads again.
  reads.agents = 0;
  reads.table = 0;
  reads.codex = 0;
  thread.clock.ms += LATE_MS;
  return { thread, reads, answers, cardId: card.messageId };
}

type HeldScenario = { name: string; held: ReadKind; open: readonly ReadKind[] };

/** Each source in turn is the read that outlasts the cache window; the other two answer early. */
const HELD_SCENARIOS: readonly HeldScenario[] = [
  { name: "the agents listing", held: "agents", open: ["table", "codex"] },
  { name: "the host table", held: "table", open: ["agents", "codex"] },
  { name: "the command-line listing", held: "codex", open: ["agents", "table"] }
];

/**
 * Approves the card while one read is held. The three reads start first and keep their answers; `meanwhile` runs
 * then; the other two are released; the clock moves past the window; and the held read is released last.
 */
async function approveWithHeldRead(
  t: TestContext,
  scenario: HeldScenario,
  meanwhile: (answers: Answers) => void
): Promise<{
  thread: Thread;
  reads: Reads;
  cardId: string;
  reply: Awaited<ReturnType<typeof cardPost>>;
}> {
  const { thread, reads, answers, cardId } = await codexCardThread(t);
  const held = holdAll(answers);
  const reply = cardPost(thread, "approve", cardId, CODEX);
  try {
    await waitUntil(
      () => reads.agents === 1 && reads.table === 1 && reads.codex === 1,
      {
        timeoutMs: IN_FLIGHT_LIMIT_MS,
        describe: () =>
          `the three reads in flight, got ${JSON.stringify(reads)}`
      }
    );
    meanwhile(answers);
    for (const kind of scenario.open) held[kind].release();
    thread.clock.ms += LATE_MS;
  } finally {
    held[scenario.held].release();
  }
  return { thread, reads, cardId, reply: await reply };
}

for (const scenario of HELD_SCENARIOS) {
  test(`an approve whose read of ${scenario.name} outlasts the window is refused when a resume takes the session meanwhile`, async (t) => {
    const { thread, cardId, reply } = await approveWithHeldRead(
      t,
      scenario,
      occupy
    );

    assert.equal(reply.status, 409);
    assert.equal(parseReply(reply).reason, "owner_active");
    const slot = (await stateOf(thread)).slots[
      slotKey({
        workspaceId: thread.info.id,
        threadId: thread.threadId,
        profile: CODEX
      })
    ];
    assert.equal(slot?.generation, 1);
    assert.deepEqual(slot?.owner, {});
    const card = (await cardsOf(thread)).find(
      (item) => item.messageId === cardId
    );
    assert.notEqual(card?.status, "starting");
    assert.equal(thread.runs.starts.length, 0);
  });

  test(`an approve whose read of ${scenario.name} outlasts the window, with no occupant, starts the turn`, async (t) => {
    const { reply, reads } = await approveWithHeldRead(
      t,
      scenario,
      () => undefined
    );

    assert.equal(reply.status, 200);
    assert.equal(parseReply(reply).decision, "started");
    assert.deepEqual(reads, TWO_EACH);
  });
}

test("an approve whose reads are all fast starts the turn with exactly one read of each source", async (t) => {
  const { thread, reads, cardId } = await codexCardThread(t);
  const reply = await cardPost(thread, "approve", cardId, CODEX);

  assert.equal(reply.status, 200);
  assert.equal(parseReply(reply).decision, "started");
  assert.deepEqual(reads, ONE_EACH);
});

test("an approve refused before the judgment reads none of the three sources", async (t) => {
  const { thread, reads, cardId } = await codexCardThread(t);
  const missing = await cardPost(thread, "approve", `${cardId}-missing`, CODEX);

  assert.equal(missing.status, 409);
  assert.deepEqual(parseReply(missing), {
    decision: "refused",
    reason: "not_found"
  });
  assert.deepEqual(reads, NONE);
});
