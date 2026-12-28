import assert from "node:assert/strict";
import test from "node:test";
import type { ObserveInput } from "../src/daemon/session-registry.js";
import {
  ARCHITECT,
  ARCHITECT_KEY,
  HOST,
  NOW,
  SESSION_B,
  STARTED,
  createRegistryHarness,
  entry,
  iso,
  live,
  type RegistryHarness
} from "./daemon-session-fixtures.js";

/**
 * The slot rules with two live Claude processes, through the registry. OUTER is the process first bound to the slot,
 * on session A (the id the reservation minted). A clear moves OUTER to session B. INNER is a second process, started
 * later, still on session A. Each observation is a verified post of the process it names, with the session it is
 * listed with.
 */
const OUTER = 100;
const INNER = 200;
const OUTER_STARTED = STARTED;
const INNER_STARTED = STARTED + 1000;

type SessionName = "A" | "B";
type Process = { pid: number; session: SessionName; startedAt: number };

type Expect = {
  decision: string;
  ownerPid: number;
  generation: number;
  session: SessionName;
  conflicts: number;
};

type Step = { listed: Process[]; post: Process; expect: Expect };

const OUTER_A: Process = { pid: OUTER, session: "A", startedAt: OUTER_STARTED };
const OUTER_B: Process = { pid: OUTER, session: "B", startedAt: OUTER_STARTED };
const INNER_A: Process = { pid: INNER, session: "A", startedAt: INNER_STARTED };

const ROWS: Array<{ name: string; steps: Step[] }> = [
  {
    name: "A/B: the outer clears to B and keeps the slot; the inner still on A is recorded and the owner stays",
    steps: [
      {
        listed: [OUTER_B],
        post: OUTER_B,
        expect: {
          decision: "reconciled",
          ownerPid: OUTER,
          generation: 1,
          session: "B",
          conflicts: 0
        }
      },
      {
        listed: [OUTER_B, INNER_A],
        post: INNER_A,
        expect: {
          decision: "conflict_recorded",
          ownerPid: OUTER,
          generation: 1,
          session: "B",
          conflicts: 1
        }
      }
    ]
  },
  {
    name: "two live pids on one session: the second is a conflict, the owner stays, and the owner posts again once the inner exits",
    steps: [
      {
        listed: [OUTER_A, INNER_A],
        post: INNER_A,
        expect: {
          decision: "conflict_recorded",
          ownerPid: OUTER,
          generation: 1,
          session: "A",
          conflicts: 1
        }
      },
      {
        listed: [OUTER_A],
        post: OUTER_A,
        expect: {
          decision: "refreshed",
          ownerPid: OUTER,
          generation: 1,
          session: "A",
          conflicts: 1
        }
      }
    ]
  }
];

async function harness(t: {
  after(fn: () => unknown): void;
}): Promise<RegistryHarness> {
  const h = await createRegistryHarness();
  t.after(() => h.cleanup());
  return h;
}

/**
 * OUTER reserves the slot; the reservation mints session A, which the listing must carry. The first verified post of
 * OUTER claims the slot, so the binding belongs to OUTER at generation 1 with the reservation's owner token.
 */
async function bindOuter(
  h: RegistryHarness
): Promise<{ ownerToken: string; sessions: Record<SessionName, string> }> {
  const reserved = await h.registry.acquire(
    { slot: ARCHITECT, expectedGeneration: 0, hostId: HOST },
    h.probe
  );
  assert.ok("ownerToken" in reserved);
  const sessions: Record<SessionName, string> = {
    A: reserved.nativeSessionId,
    B: SESSION_B
  };
  h.setAgents(live([entry(OUTER, sessions.A, OUTER_STARTED)]));
  const claimed = await h.registry.observe(
    observationOf(OUTER_A, sessions, 0),
    h.probe
  );
  assert.equal(claimed.decision, "claimed");
  return { ownerToken: reserved.ownerToken, sessions };
}

function observationOf(
  post: Process,
  sessions: Record<SessionName, string>,
  index: number
): ObserveInput {
  return {
    slot: ARCHITECT,
    role: "architect",
    observedAt: iso(NOW + (index + 1) * 1000),
    identity: {
      nativeSessionId: sessions[post.session],
      clientPid: post.pid,
      clientStartedAt: post.startedAt,
      hostId: HOST
    }
  };
}

for (const row of ROWS) {
  test(`slot rules, two processes: ${row.name}`, async (t) => {
    const h = await harness(t);
    const { ownerToken, sessions } = await bindOuter(h);
    for (const [index, step] of row.steps.entries()) {
      h.setAgents(
        live(
          step.listed.map((process) =>
            entry(process.pid, sessions[process.session], process.startedAt)
          )
        )
      );
      const result = await h.registry.observe(
        observationOf(step.post, sessions, index + 1),
        h.probe
      );
      const stored = (await h.readRegistry()).slots[ARCHITECT_KEY];
      assert.equal(result.decision, step.expect.decision);
      assert.equal(stored.owner.clientPid, step.expect.ownerPid);
      assert.equal(stored.generation, step.expect.generation);
      assert.equal(stored.nativeSessionId, sessions[step.expect.session]);
      assert.equal(stored.conflicts.length, step.expect.conflicts);
      assert.equal(stored.owner.ownerToken, ownerToken);
    }
  });
}
