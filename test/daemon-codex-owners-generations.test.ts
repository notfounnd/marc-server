import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionBinding } from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { workspaceKeyOf } from "../src/daemon/codex-host-endpoint.js";
import { createHostedOwners } from "../src/daemon/codex-host-owners.js";
import { staleBoundOf } from "../src/daemon/codex-host-view.js";
import type {
  SessionProbe,
  SessionRegistry
} from "../src/daemon/session-registry.js";

const ROOT = "C:\\Projetos\\fixture";
const KEY = workspaceKeyOf(ROOT, "win32");
const HOST = "host-1";
const PROBE = (async () => ({ status: "free" })) as unknown as SessionProbe;

type Options = {
  workspaceId?: string;
  hostId?: string;
  hostGeneration?: number;
};

/** A binding that this host owns under the given generation, unless the options say otherwise. */
function bindingOf(threadId: string, options: Options): SessionBinding {
  return {
    workspaceId: options.workspaceId ?? "ws-1",
    threadId,
    profile: `profile-${threadId}`,
    client: "codex",
    nativeSessionId: `native-${threadId}`,
    hostId: options.hostId ?? HOST,
    origin: "open",
    generation: 2,
    owner: {
      ownerToken: `token-${threadId}`,
      hostGeneration: options.hostGeneration
    },
    boundAt: "2026-11-17T12:00:00.000Z",
    conflicts: []
  } as unknown as SessionBinding;
}

/** A registry of the given slots. It records each release by thread, and refuses the threads named in `refuse`. */
function registryOf(
  slots: SessionBinding[],
  released: string[],
  refuse: readonly string[] = []
): SessionRegistry {
  // Every slot is released, except the threads named in `refuse`, which the registry refuses as not_owner.
  const verdicts: Record<string, { decision: string; reason?: string }> = {
    ...Object.fromEntries(
      slots.map((binding) => [binding.threadId, { decision: "released" }])
    ),
    ...Object.fromEntries(
      refuse.map((id) => [id, { decision: "refused", reason: "not_owner" }])
    )
  };
  return {
    read: async () => ({
      status: "valid",
      file: {
        slots: Object.fromEntries(
          slots.map((binding) => [`${binding.threadId}`, binding])
        )
      }
    }),
    readAvailable: async () => ({
      status: "ready",
      file: {
        slots: Object.fromEntries(
          slots.map((binding) => [`${binding.threadId}`, binding])
        )
      },
      invalid: []
    }),
    release: async (call: { slot: { threadId: string } }) => {
      released.push(call.slot.threadId);
      return verdicts[call.slot.threadId] as {
        decision: string;
        reason?: string;
      };
    }
  } as unknown as SessionRegistry;
}

function ownersOf(
  slots: SessionBinding[],
  released: string[],
  messages: string[] = [],
  refuse: readonly string[] = []
) {
  return createHostedOwners({
    registry: registryOf(slots, released, refuse),
    workspaces: async () => [
      { id: "ws-1", rootPath: ROOT } as unknown as WorkspaceInfo
    ],
    probeOf: () => PROBE,
    hostId: HOST,
    platform: "win32",
    report: (message) => messages.push(message)
  });
}

test("releaseOlder frees only the owners of an earlier generation of this host and this workspace", async () => {
  const slots = [
    bindingOf("old", { hostGeneration: 2 }),
    bindingOf("current", { hostGeneration: 4 }),
    bindingOf("newer", { hostGeneration: 5 }),
    bindingOf("other-host", { hostId: "host-2", hostGeneration: 1 }),
    bindingOf("other-ws", { workspaceId: "ws-2", hostGeneration: 1 }),
    bindingOf("no-generation", { hostGeneration: undefined })
  ];
  const released: string[] = [];
  await ownersOf(slots, released).releaseOlder(KEY, 4);
  assert.deepEqual(released, ["old"]);
});

test("releaseOlder for another workspace key frees nothing", async () => {
  const released: string[] = [];
  const slots = [bindingOf("old", { hostGeneration: 2 })];
  await ownersOf(slots, released).releaseOlder("another-key", 4);
  assert.deepEqual(released, []);
});

test("stopped still frees only the owners of the exact generation", async () => {
  const released: string[] = [];
  const slots = [
    bindingOf("exact", { hostGeneration: 4 }),
    bindingOf("earlier", { hostGeneration: 2 })
  ];
  await ownersOf(slots, released).stopped(KEY, 4);
  assert.deepEqual(released, ["exact"]);
});

test("a release the registry refuses is reported with its reason, and a release it accepts is not", async () => {
  const released: string[] = [];
  const messages: string[] = [];
  const slots = [
    bindingOf("refused-one", { hostGeneration: 2 }),
    bindingOf("accepted-one", { hostGeneration: 2 })
  ];
  await ownersOf(slots, released, messages, ["refused-one"]).stopped(KEY, 2);
  assert.deepEqual(released.sort(), ["accepted-one", "refused-one"]);
  assert.equal(messages.length, 1);
  assert.match(messages[0] as string, /refused-one/);
  assert.match(messages[0] as string, /not_owner/);
  assert.doesNotMatch(messages[0] as string, /token-/);
});

test("an owner re-acquired with another token between the read and the release is not released", async () => {
  // The registry's swap compares the token it is given with the stored one. The owner is re-acquired after the read.
  let stored = "token-old";
  const released: string[] = [];
  const messages: string[] = [];
  const VERDICT_BY_TOKEN: Record<
    string,
    { decision: string; reason?: string }
  > = {
    "token-old": { decision: "refused", reason: "not_owner" },
    "token-new": { decision: "released" }
  };
  const RELEASED_BY_DECISION: Record<string, (token: string) => string[]> = {
    released: (token) => [token],
    refused: () => []
  };
  const registry = {
    readAvailable: async () => {
      stored = "token-new";
      return {
        status: "ready",
        file: { slots: { old: bindingOf("old", { hostGeneration: 2 }) } },
        invalid: []
      };
    },
    release: async (call: { ownerToken: string }) => {
      // Only the token stored at release time is released; the old one is refused as not_owner.
      const verdict = VERDICT_BY_TOKEN[call.ownerToken] as {
        decision: string;
        reason?: string;
      };
      released.push(...RELEASED_BY_DECISION[verdict.decision](call.ownerToken));
      return verdict;
    }
  } as unknown as SessionRegistry;
  await createHostedOwners({
    registry,
    workspaces: async () => [
      { id: "ws-1", rootPath: ROOT } as unknown as WorkspaceInfo
    ],
    probeOf: () => PROBE,
    hostId: HOST,
    platform: "win32",
    report: (message) => messages.push(message)
  }).releaseOlder(KEY, 4);
  assert.deepEqual(released, []);
  assert.equal(stored, "token-new");
  assert.match(messages[0] as string, /not_owner/);
});

test("a start that is not ready frees the owners up to its last generation, and not the one it takes", async () => {
  // The view is read before the bindings. A starting entry at generation 1 bounds the release at 2, so an owner of
  // generation 2, acquired between the two reads, is kept.
  const released: string[] = [];
  const slots = [
    bindingOf("dead", { hostGeneration: 1 }),
    bindingOf("acquired", { hostGeneration: 2 })
  ];
  const bound = staleBoundOf({ phase: "starting", generation: 1 });
  assert.equal(bound, 2);
  await ownersOf(slots, released).releaseOlder(KEY, 2);
  assert.deepEqual(released, ["dead"]);
});

test("the bound is the live generation of a ready host, one above the last generation of any other entry, and none without an entry", () => {
  assert.equal(staleBoundOf({ phase: "ready", generation: 2 }), 2);
  assert.equal(staleBoundOf({ phase: "stopping", generation: 2 }), 3);
  assert.equal(staleBoundOf({ phase: "absent", generation: 0 }), 1);
  assert.equal(staleBoundOf(undefined), undefined);
});
