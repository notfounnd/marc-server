import assert from "node:assert/strict";
import test from "node:test";
import { workspaceKeyOf } from "../src/daemon/codex-host-endpoint.js";
import type { ActivationServices } from "../src/daemon/activation-views.js";
import {
  createSupervisionService,
  type SupervisionHost
} from "../src/daemon/supervision-service.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { waitUntil } from "./wait-until.js";

const ROOT = "C:/work/own";
const KEY = workspaceKeyOf(ROOT, process.platform);
const WORKSPACE = {
  id: "ws-own",
  rootPath: ROOT,
  marcPath: `${ROOT}/.marc`
} as unknown as WorkspaceInfo;
const THREAD = "thread-own";
/** A long re-judge interval, so only a test's own calls run the re-judge. */
const NEVER_MS = 60_000;

type CardFact = { status: string; reason?: string };

/**
 * A fixture whose records and pause the test changes between calls. A pass begins by writing the thread, so the
 * write is counted as the pass's entry point; the write then fails, which ends the pass without touching the fixture.
 */
function fixtureOf(rejudgeMs: number): {
  host: SupervisionHost;
  records: CardFact[];
  paused: { value: boolean };
  passes: () => number;
} {
  let attempts = 0;
  const records: CardFact[] = [];
  const paused = { value: false };
  const services = {
    threads: {
      scopes: async () => [{ workspaceId: WORKSPACE.id, threadId: THREAD }],
      read: async () => ({
        status: "ready",
        file: {
          supervision: { records: [...records], floors: {} }
        } as unknown as ThreadFile
      }),
      update: async () => {
        attempts += 1;
        throw new Error("the pass ends here");
      }
    },
    ledger: {
      workspaceState: async () => ({ status: "ready", paused: paused.value })
    }
  } as unknown as ActivationServices;
  const host = {
    services,
    sessions: {},
    options: {
      runner: { start: () => undefined },
      settleMs: 0,
      rejudgeMs
    },
    listWorkspaces: async () => [WORKSPACE],
    notify: () => undefined
  } as unknown as SupervisionHost;
  return { host, records, paused, passes: () => attempts };
}

test("a channel change arms the re-judge for a waiting card a slot change can clear, and a tick passes again", async (t) => {
  const fixture = fixtureOf(2);
  fixture.records.push({ status: "waiting", reason: "not_listening" });
  const service = createSupervisionService(fixture.host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await waitUntil(() => fixture.passes() >= 2, {
    describe: () => "a pass from the channel change and one from a tick"
  });
  assert.equal(service.rejudgeScheduled(), true);
});

test("a waiting card that does not depend on the slot arms no re-judge and no tick pass", async (t) => {
  const fixture = fixtureOf(NEVER_MS);
  fixture.records.push({ status: "waiting", reason: "cycles_exhausted" });
  const service = createSupervisionService(fixture.host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await waitUntil(() => fixture.passes() === 1, {
    describe: () => "the channel change's pass"
  });
  await service.idle();
  assert.equal(service.rejudgeScheduled(), false);
  await service.rejudgeAll();
  await service.idle();
  assert.equal(fixture.passes(), 1);
});

test("an awaiting card arms no re-judge either", async (t) => {
  const fixture = fixtureOf(NEVER_MS);
  fixture.records.push({ status: "awaiting_confirmation" });
  const service = createSupervisionService(fixture.host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await service.idle();
  assert.equal(service.rejudgeScheduled(), false);
});

test("stop clears the re-judge timer", async (t) => {
  const fixture = fixtureOf(NEVER_MS);
  fixture.records.push({ status: "waiting", reason: "busy" });
  const service = createSupervisionService(fixture.host);
  service.onChannelChange(KEY);
  await service.idle();
  assert.equal(service.rejudgeScheduled(), true);
  service.stop();
  assert.equal(service.rejudgeScheduled(), false);
  t.after(() => service.stop());
});

test("a tick and a channel change for one thread coalesce into one pass", async (t) => {
  const fixture = fixtureOf(NEVER_MS);
  fixture.records.push({ status: "waiting", reason: "not_listening" });
  const service = createSupervisionService(fixture.host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await service.idle();
  await service.rejudgeAll();
  await waitUntil(() => fixture.passes() === 1, {
    describe: () => "one pass for the change and the tick"
  });
  await service.idle();
  assert.equal(fixture.passes(), 1);
});

test("the timer stops once the card leaves", async (t) => {
  const fixture = fixtureOf(NEVER_MS);
  fixture.records.push({ status: "waiting", reason: "not_listening" });
  const service = createSupervisionService(fixture.host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await service.idle();
  assert.equal(service.rejudgeScheduled(), true);
  fixture.records.length = 0;
  await service.rejudgeAll();
  assert.equal(service.rejudgeScheduled(), false);
});

test("a paused workspace is not re-judged, and its timer stops", async (t) => {
  const fixture = fixtureOf(NEVER_MS);
  fixture.records.push({ status: "waiting", reason: "not_listening" });
  const service = createSupervisionService(fixture.host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await service.idle();
  assert.equal(service.rejudgeScheduled(), true);
  fixture.paused.value = true;
  const before = fixture.passes();
  await service.rejudgeAll();
  await service.idle();
  assert.equal(service.rejudgeScheduled(), false);
  assert.equal(fixture.passes(), before);
});
