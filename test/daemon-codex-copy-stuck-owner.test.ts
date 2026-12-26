import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionBinding } from "../src/core/session-slots.js";
import type { CodexResumeFact, ProcessRow } from "../src/core/process-table.js";
import { fakeLaunchOf, waitUntil } from "./codex-host-real-process.js";
import {
  clickOf,
  lineOf,
  NATIVE,
  ownerBinding,
  PROFILE,
  ROUTE_OWNER,
  setup,
  slotOf,
  socketOf,
  TIMEOUT,
  writeSlot,
  type Setup
} from "./daemon-codex-copy-fixtures.js";

/** An owner of a host generation that a stopped host left behind, as a stop that never freed it would. */
async function stuckOwner(s: Setup, hostGeneration: number): Promise<void> {
  await writeSlot(
    s.daemon.dataDir,
    s.workspaceId,
    s.threadId,
    ownerBinding(s.workspaceId, s.threadId, {
      ownerToken: "stuck-owner",
      hostGeneration
    } as SessionBinding["owner"])
  );
}

/** Starts a host with a copy, then stops it by the idle sweep and waits until the stop has freed its owner. */
async function startAndStop(s: Setup): Promise<void> {
  assert.equal((await clickOf(s, { profile: PROFILE })).status, 200);
  const services = s.holder.services;
  assert.ok(services);
  await services.hosts.sweep();
  const freed = await waitUntil(
    async () => (await slotOf(s)).endedAt !== undefined
  );
  assert.equal(freed, true);
}

test(
  "a stuck owner of generation 3 with no live host is freed, and the copy opens the session on generation 4",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, { graceMs: 0 });
    await startAndStop(s);
    await startAndStop(s);
    await startAndStop(s);
    await stuckOwner(s, 3);
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 200);
    assert.deepEqual(JSON.parse(reply.text), {
      status: "ready",
      text: lineOf(s),
      socketUrl: socketOf(s),
      sessionId: NATIVE,
      nativePath: "codex",
      packageEnv: {}
    });
    const services = s.holder.services;
    assert.ok(services);
    assert.equal(services.generationOf(s.root), 4);
    const slot = await slotOf(s);
    assert.notEqual(slot.owner.ownerToken, "stuck-owner");
    assert.equal(slot.owner.hostGeneration, 4);
  }
);

test(
  "a live host keeps the owner of its own generation, and the second copy reuses it",
  TIMEOUT,
  async (t) => {
    const s = await setup(t, {});
    assert.equal((await clickOf(s, { profile: PROFILE })).status, 200);
    const before = await slotOf(s);
    assert.equal(before.owner.ownerToken, ROUTE_OWNER);
    assert.equal(before.owner.hostGeneration, 1);
    // The presence caches the process table for two seconds on the fixed test clock. The clock moves past that
    // window, so the second click reads the live host as it stands after the first click.
    s.clock.now += 5_000;
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 200, reply.text);
    assert.deepEqual(JSON.parse(reply.text), {
      status: "ready",
      text: lineOf(s),
      socketUrl: socketOf(s),
      sessionId: NATIVE,
      nativePath: "codex",
      packageEnv: {}
    });
    const slot = await slotOf(s);
    // A release would have ended the owner, and a fresh acquire would have moved the slot's generation.
    assert.equal(slot.endedAt, undefined);
    assert.equal(slot.generation, before.generation);
    assert.equal(slot.owner.ownerToken, ROUTE_OWNER);
    assert.equal(slot.owner.hostGeneration, 1);
  }
);

test(
  "a live native resume stays blocked after the dead owner is freed, and no host starts",
  TIMEOUT,
  async (t) => {
    // The table and the resumes are read by reference, so the live resume appears after the first start and stop.
    const rows: ProcessRow[] = [];
    const resumes: CodexResumeFact[] = [];
    const s = await setup(t, {
      graceMs: 0,
      table: { list: async () => ({ status: "available", rows }) },
      resumes
    });
    await startAndStop(s);
    await stuckOwner(s, 1);
    rows.push({ pid: 4242, ppid: 1, startedAt: 9_000 });
    resumes.push({ pid: 4242, startedAt: 9_000, nativeSessionId: NATIVE });
    const reply = await clickOf(s, { profile: PROFILE });
    assert.equal(reply.status, 409);
    const body = JSON.parse(reply.text) as {
      status: string;
      sessionReason?: string;
    };
    assert.equal(body.status, "blocked");
    assert.equal(body.sessionReason, "resume_process_found");
    const services = s.holder.services;
    assert.ok(services);
    assert.equal(services.hosts.phaseOf(s.root), "absent");
    const slot = await slotOf(s);
    // The dead owner was freed before the gate read the slot, and the block is still the live native resume.
    assert.notEqual(slot.endedAt, undefined);
    assert.notEqual(slot.owner.ownerToken, ROUTE_OWNER);
  }
);

/** A one-shot gate: `reached` resolves when a caller arrives, and `open` lets that caller through once released. */
function gateOf() {
  let arrive: () => void = () => undefined;
  let release: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    arrive = () => resolve();
  });
  const open = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  return { reached, open, arrive: () => arrive(), release: () => release() };
}

test(
  "a copy that starts a host does not free the owner of the generation a second copy reads while the start is pending",
  TIMEOUT,
  async (t) => {
    const entered = gateOf();
    const s = await setup(t, {
      launch: (dataDir) => {
        const port = fakeLaunchOf(dataDir);
        return {
          resolve: async (root) => {
            entered.arrive();
            await entered.open;
            return port.resolve(root);
          }
        };
      }
    });
    const first = clickOf(s, { profile: PROFILE });
    try {
      await entered.reached;
      // The first copy has created the entry and waits at its launch, so the entry is not ready. The owner stands for
      // the generation the first copy acquires once the host is ready; the second copy reads it after its own phase read.
      await writeSlot(
        s.daemon.dataDir,
        s.workspaceId,
        s.threadId,
        ownerBinding(s.workspaceId, s.threadId, {
          ownerToken: "acquired-first",
          hostGeneration: 1
        } as SessionBinding["owner"])
      );
      const second = await clickOf(s, { profile: PROFILE });
      assert.equal(second.status, 409);
      const slot = await slotOf(s);
      assert.equal(slot.endedAt, undefined);
      assert.equal(slot.owner.ownerToken, "acquired-first");
      assert.equal(slot.owner.hostGeneration, 1);
    } finally {
      entered.release();
    }
    assert.equal((await first).status, 200);
  }
);
