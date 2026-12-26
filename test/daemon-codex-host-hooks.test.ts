import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostController } from "../src/daemon/codex-host-controller.js";
import { hostHooksOf } from "../src/daemon/codex-host-hooks.js";
import type { HostedOwners } from "../src/daemon/codex-host-owners.js";
import type { HostStartInfo } from "../src/daemon/codex-host-entry.js";
import { waitUntil } from "./codex-host-real-process.js";

const KEY = "key-1";

type Controller = Pick<
  HostController,
  "generationOf" | "hostStopped" | "hostReady"
>;

/** A controller that records its calls in order. The close can reject, never end, or resolve. */
function controllerOf(
  calls: string[],
  options: { generation?: number; close?: () => Promise<void> }
): Controller {
  return {
    generationOf: () => options.generation,
    hostStopped: async () => {
      calls.push("hostStopped");
      await options.close?.();
    },
    hostReady: async () => {
      calls.push("hostReady");
      return { status: "ready" };
    }
  };
}

/** Owners that record each release by workspace key and generation. */
function ownersOf(
  calls: string[],
  options: { releaseOlder?: () => Promise<void> } = {}
): HostedOwners {
  return {
    stopped: async (key, generation) => {
      calls.push(`stopped:${key}:${generation}`);
    },
    releaseOlder: async (key, generation) => {
      calls.push(`older:${key}:${generation}`);
      await options.releaseOlder?.();
    },
    startup: async () => undefined,
    claim: async () => true
  };
}

function infoOf(generation: number): HostStartInfo {
  return { workspaceKey: KEY, generation } as unknown as HostStartInfo;
}

test("a link close that rejects still frees the owners of the stopped generation, first, and reports the failure", async () => {
  const calls: string[] = [];
  const messages: string[] = [];
  const hooks = hostHooksOf({
    controller: controllerOf(calls, {
      generation: 3,
      close: async () => {
        throw new Error("close failed");
      }
    }),
    owners: () => ownersOf(calls),
    report: (message) => messages.push(message)
  });
  await hooks.onStopped(KEY);
  assert.deepEqual(calls, [`stopped:${KEY}:3`, "hostStopped"]);
  assert.deepEqual(messages, ["close of the host link failed: close failed"]);
});

test("a link close that never ends does not keep the owners of the stopped generation", async () => {
  const calls: string[] = [];
  const hooks = hostHooksOf({
    controller: controllerOf(calls, {
      generation: 3,
      close: () => new Promise<void>(() => undefined)
    }),
    owners: () => ownersOf(calls),
    report: () => undefined
  });
  void hooks.onStopped(KEY);
  const released = await waitUntil(async () =>
    calls.includes(`stopped:${KEY}:3`)
  );
  assert.equal(released, true);
});

test("a stop with no recorded generation frees nothing, and says why", async () => {
  const calls: string[] = [];
  const messages: string[] = [];
  const hooks = hostHooksOf({
    controller: controllerOf(calls, { generation: undefined }),
    owners: () => ownersOf(calls),
    report: (message) => messages.push(message)
  });
  await hooks.onStopped(KEY);
  assert.deepEqual(calls, ["hostStopped"]);
  assert.equal(messages.length, 1);
  assert.match(messages[0] ?? "", /no generation was recorded/);
});

test("a host that becomes ready frees the owners of earlier generations before it starts", async () => {
  const calls: string[] = [];
  const hooks = hostHooksOf({
    controller: controllerOf(calls, {}),
    owners: () => ownersOf(calls),
    report: () => undefined
  });
  const answer = await hooks.onReady(infoOf(4));
  assert.deepEqual(answer, { status: "ready" });
  assert.deepEqual(calls, [`older:${KEY}:4`, "hostReady"]);
});

test("a failed release of earlier generations is reported, and the host still starts", async () => {
  const calls: string[] = [];
  const messages: string[] = [];
  const hooks = hostHooksOf({
    controller: controllerOf(calls, {}),
    owners: () =>
      ownersOf(calls, {
        releaseOlder: async () => {
          throw new Error("registry unavailable");
        }
      }),
    report: (message) => messages.push(message)
  });
  const answer = await hooks.onReady(infoOf(4));
  assert.deepEqual(answer, { status: "ready" });
  assert.deepEqual(calls, [`older:${KEY}:4`, "hostReady"]);
  assert.deepEqual(messages, [
    "release of the owners of earlier generations failed: registry unavailable"
  ]);
});
