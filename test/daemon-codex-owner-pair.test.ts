import assert from "node:assert/strict";
import test from "node:test";
import type { SessionBinding } from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { workspaceKeyOf } from "../src/daemon/codex-host-endpoint.js";
import { createHostedOwners } from "../src/daemon/codex-host-owners.js";
import type {
  SessionProbe,
  SessionRegistry
} from "../src/daemon/session-registry.js";

const ROOT = "C:\\Projetos\\fixture";
const WORKSPACE_ID = "ws-1";
const HOST = "host-1";
const THREAD = "thread-1";
const NOW = "2026-11-17T12:00:00.000Z";
/** Two Codex profiles on one mARC thread, each with its own native session. */
const NATIVE_A = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a01";
const NATIVE_B = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a02";

type Call = { op: "acquire" | "release"; profile: string };

function slotOf(
  profile: string,
  nativeSessionId: string,
  hostGeneration: number,
  ownerToken: string
): SessionBinding {
  return {
    workspaceId: WORKSPACE_ID,
    threadId: THREAD,
    profile,
    client: "codex",
    nativeSessionId,
    hostId: HOST,
    origin: "open",
    generation: 1,
    owner: {
      ownerToken,
      clientPid: 4242,
      clientStartedAt: 1000,
      hostGeneration
    },
    boundAt: NOW,
    conflicts: []
  } as unknown as SessionBinding;
}

const SLOT_A = slotOf("codex-a", NATIVE_A, 1, "token-a");
const SLOT_B = slotOf("codex-b", NATIVE_B, 1, "token-b");

const PROBE = (async () => ({ status: "free" })) as unknown as SessionProbe;

/** A registry of the given slots that records each write by the profile it touched. */
function registryOf(slots: SessionBinding[], calls: Call[]): SessionRegistry {
  return {
    read: async () => ({
      status: "valid",
      file: {
        slots: Object.fromEntries(
          slots.map((binding) => [binding.profile, binding])
        )
      }
    }),
    readAvailable: async () => ({
      status: "ready",
      file: {
        slots: Object.fromEntries(
          slots.map((binding) => [binding.profile, binding])
        )
      },
      invalid: []
    }),
    acquire: async (input: { slot: { profile: string } }) => {
      calls.push({ op: "acquire", profile: input.slot.profile });
      return { decision: "acquired" };
    },
    release: async (call: { slot: { profile: string } }) => {
      calls.push({ op: "release", profile: call.slot.profile });
      return { decision: "released" };
    }
  } as unknown as SessionRegistry;
}

function ownersOf(slots: SessionBinding[], calls: Call[]) {
  return createHostedOwners({
    registry: registryOf(slots, calls),
    workspaces: async () => [
      { id: WORKSPACE_ID, rootPath: ROOT } as unknown as WorkspaceInfo
    ],
    probeOf: () => PROBE,
    hostId: HOST,
    platform: "win32"
  });
}

test("a claim by one session's pair takes only the slot of that pair", async () => {
  const calls: Call[] = [];
  const owners = ownersOf([SLOT_A, SLOT_B], calls);
  const first = await owners.claim(
    ROOT,
    { threadId: THREAD, nativeSessionId: NATIVE_A },
    2
  );
  assert.equal(first, true);
  assert.deepEqual(calls, [{ op: "acquire", profile: "codex-a" }]);

  const second = await owners.claim(
    ROOT,
    { threadId: THREAD, nativeSessionId: NATIVE_B },
    2
  );
  assert.equal(second, true);
  assert.deepEqual(calls, [
    { op: "acquire", profile: "codex-a" },
    { op: "acquire", profile: "codex-b" }
  ]);
});

test("a pair that names no slot, or an incomplete pair, holds no owner", async () => {
  const calls: Call[] = [];
  const owners = ownersOf([SLOT_A, SLOT_B], calls);
  const answers = [
    await owners.claim(
      ROOT,
      {
        threadId: THREAD,
        nativeSessionId: "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a09"
      },
      2
    ),
    await owners.claim(ROOT, { threadId: THREAD, nativeSessionId: "" }, 2),
    await owners.claim(ROOT, { threadId: "", nativeSessionId: NATIVE_A }, 2)
  ];
  assert.deepEqual(answers, [true, true, true]);
  assert.deepEqual(calls, []);
});

test("stopping a host frees only the slot owned under its generation", async () => {
  const calls: Call[] = [];
  const owners = ownersOf(
    [
      slotOf("codex-a", NATIVE_A, 1, "token-a"),
      slotOf("codex-b", NATIVE_B, 2, "token-b")
    ],
    calls
  );
  await owners.stopped(workspaceKeyOf(ROOT, "win32"), 1);
  assert.deepEqual(calls, [{ op: "release", profile: "codex-a" }]);
});
