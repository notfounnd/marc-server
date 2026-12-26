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

/**
 * A thread store that counts the passes. A pass begins by writing the thread, so the write is the pass's entry point;
 * the write then fails, which ends the pass without touching the fixture. Each attempt is one pass.
 */
function hostWith(records: number): {
  host: SupervisionHost;
  passes: () => number;
} {
  let attempts = 0;
  const file = {
    supervision: {
      records: Array.from({ length: records }, () => ({})),
      floors: {}
    }
  } as unknown as ThreadFile;
  const services = {
    threads: {
      scopes: async () => [{ workspaceId: WORKSPACE.id, threadId: THREAD }],
      read: async () => ({ status: "ready", file }),
      update: async () => {
        attempts += 1;
        throw new Error("the pass ends here");
      }
    }
  } as unknown as ActivationServices;
  const host = {
    services,
    sessions: {},
    options: { runner: { start: () => undefined }, settleMs: 0 },
    listWorkspaces: async () => [WORKSPACE],
    notify: () => undefined
  } as unknown as SupervisionHost;
  return { host, passes: () => attempts };
}

test("a burst of channel changes settles into one pass over the thread", async (t) => {
  const { host, passes } = hostWith(1);
  const service = createSupervisionService(host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  service.onChannelChange(KEY);
  service.onChannelChange(KEY);
  await waitUntil(() => passes() === 1, {
    describe: () => "the settled pass"
  });
  await service.idle();
  assert.equal(passes(), 1);
});

test("a later channel change, once its pass ran, gets a pass of its own", async (t) => {
  const { host, passes } = hostWith(1);
  const service = createSupervisionService(host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await waitUntil(() => passes() === 1, { describe: () => "first pass" });
  await service.idle();
  service.onChannelChange(KEY);
  await waitUntil(() => passes() === 2, { describe: () => "second pass" });
  await service.idle();
  assert.equal(passes(), 2);
});

test("a thread with no supervision records gets no pass on a channel change", async (t) => {
  const { host, passes } = hostWith(0);
  const service = createSupervisionService(host);
  t.after(() => service.stop());
  service.onChannelChange(KEY);
  await service.idle();
  assert.equal(passes(), 0);
});

test("a channel change for another workspace's host passes nothing", async (t) => {
  const { host, passes } = hostWith(1);
  const service = createSupervisionService(host);
  t.after(() => service.stop());
  service.onChannelChange(workspaceKeyOf("C:/work/other", process.platform));
  await service.idle();
  assert.equal(passes(), 0);
});

test("stopping the service drops a settling pass, so none runs after the close", async () => {
  const { host, passes } = hostWith(1);
  const service = createSupervisionService(host);
  service.onChannelChange(KEY);
  await service.idle();
  service.stop();
  await service.idle();
  assert.equal(passes(), 0);
});
