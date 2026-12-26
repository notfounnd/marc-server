import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import {
  slotKey,
  type SessionBinding,
  type SlotState
} from "../src/core/session-slots.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import {
  verifyIdentityIn,
  type IdentityDeps
} from "../src/daemon/activation-agent-advance.js";
import { workspaceKeyOf } from "../src/daemon/codex-host-endpoint.js";
import { createHostedOwners } from "../src/daemon/codex-host-owners.js";
import type {
  ObservedIdentity,
  ResolvedIdentity
} from "../src/daemon/presence.js";
import {
  createSessionRegistry,
  type RegistryView,
  type SessionProbe
} from "../src/daemon/session-registry.js";
import {
  THREADS_DIRECTORY,
  type ThreadScope
} from "../src/daemon/thread-store.js";

const ROOT = "C:\\Projetos\\fixture";
const KEY = workspaceKeyOf(ROOT, "win32");
const WS = "ws-1";
const HOST = "host-1";
const PROFILE = "codex-dev";
const AGENT = "claude-software-architect";
const VALID = "thread-valid";
const LOST = "thread-lost";
const PROBE = (async () => ({ status: "free" })) as unknown as SessionProbe;
/** A probe that finds the owner live, so a claim under another generation must be refused. */
const LIVE = (async () => ({
  state: "online",
  details: { busy: true, listening: false, reason: "live", pastConflict: false }
})) as unknown as SessionProbe;
const ONLINE: SlotState = {
  state: "online",
  details: {
    busy: true,
    listening: false,
    reason: "owner_listed",
    pastConflict: false
  }
};

function threadFile(dataDir: string, threadId: string): string {
  return path.join(dataDir, THREADS_DIRECTORY, WS, `${threadId}.json`);
}

/**
 * A daemon registry with two threads of this workspace, each holding an owner of generation 1 of this host. The second
 * thread's data file is removed after its write, so its marker stays and the registry reads it as lost.
 */
async function harnessOf(t: TestContext, probe: SessionProbe = PROBE) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "marc-owners-lost-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  let counter = 0;
  const registry = createSessionRegistry(dataDir, {
    now: () => "2026-12-06T12:00:00.000Z",
    newOwnerToken: () => `owner-${++counter}`,
    newSessionId: () => `session-${counter}`
  });
  for (const threadId of [VALID, LOST]) {
    const acquired = await registry.acquire(
      {
        slot: { workspaceId: WS, threadId, profile: PROFILE },
        expectedGeneration: 0,
        hostId: HOST,
        client: "codex",
        runId: `run-${threadId}`,
        hostGeneration: 1
      },
      PROBE
    );
    assert.equal(acquired.decision, "acquired");
  }
  await fs.rm(threadFile(dataDir, LOST));
  const messages: string[] = [];
  const owners = createHostedOwners({
    registry,
    workspaces: async () => [
      { id: WS, rootPath: ROOT } as unknown as WorkspaceInfo
    ],
    probeOf: () => probe,
    hostId: HOST,
    platform: "win32",
    report: (message) => messages.push(message)
  });
  return { dataDir, registry, owners, messages };
}

/** The slot of a thread as its file keeps it, read straight from the disk. */
async function slotOf(
  dataDir: string,
  threadId: string
): Promise<SessionBinding> {
  const file = JSON.parse(
    await fs.readFile(threadFile(dataDir, threadId), "utf8")
  ) as { slots: Record<string, SessionBinding> };
  return file.slots[
    slotKey({ workspaceId: WS, threadId, profile: PROFILE })
  ] as SessionBinding;
}

/** The lost thread's marker is still there, and its data file is still absent: nothing repaired it. */
async function assertLostUntouched(dataDir: string): Promise<void> {
  const names = await fs.readdir(path.dirname(threadFile(dataDir, LOST)));
  assert.equal(names.includes(`${LOST}.json`), false);
  assert.equal(
    names.some((name) => name.includes(LOST)),
    true
  );
}

const LOST_MESSAGE = `thread ${WS}/${LOST} has an unreadable registry file, so its owners are not freed: registry_lost`;

test("releaseOlder frees the dead owner of a readable thread while another thread's file is lost, and names the lost one", async (t) => {
  const h = await harnessOf(t);
  await h.owners.releaseOlder(KEY, 2);
  const slot = await slotOf(h.dataDir, VALID);
  assert.equal(slot.owner.ownerToken, undefined);
  assert.notEqual(slot.endedAt, undefined);
  assert.deepEqual(h.messages, [LOST_MESSAGE]);
  await assertLostUntouched(h.dataDir);
});

test("stopped frees the owners of its generation in a readable thread while another thread's file is lost", async (t) => {
  const h = await harnessOf(t);
  await h.owners.stopped(KEY, 1);
  const slot = await slotOf(h.dataDir, VALID);
  assert.equal(slot.owner.ownerToken, undefined);
  assert.notEqual(slot.endedAt, undefined);
  assert.deepEqual(h.messages, [LOST_MESSAGE]);
  await assertLostUntouched(h.dataDir);
});

test("startup frees the owners of the earlier generations in a readable thread while another thread's file is lost", async (t) => {
  const h = await harnessOf(t);
  await h.owners.startup();
  const slot = await slotOf(h.dataDir, VALID);
  assert.equal(slot.owner.ownerToken, undefined);
  assert.notEqual(slot.endedAt, undefined);
  assert.deepEqual(h.messages, [LOST_MESSAGE]);
  await assertLostUntouched(h.dataDir);
});

test("the available read keeps every readable slot and names each unreadable thread, and the legacy read stays fail-closed", async (t) => {
  const h = await harnessOf(t);
  const view = await h.registry.readAvailable();
  assert.equal(view.status, "ready");
  const ready = view as Extract<typeof view, { status: "ready" }>;
  assert.deepEqual(ready.invalid, [
    { workspaceId: WS, threadId: LOST, reason: "registry_lost" }
  ]);
  assert.deepEqual(
    Object.values(ready.file.slots).map((binding) => binding.threadId),
    [VALID]
  );
  const failClosed = await h.registry.read();
  assert.equal(failClosed.status, "invalid");
});

const HEALTHY_BINDING: SessionBinding = {
  workspaceId: WS,
  threadId: VALID,
  profile: AGENT,
  client: "claude-code",
  nativeSessionId: "native-1",
  hostId: HOST,
  origin: "open",
  generation: 1,
  owner: { clientPid: 4242, clientStartedAt: 1000 },
  boundAt: "2026-12-06T12:00:00.000Z",
  conflicts: []
};
const RESOLVED: ResolvedIdentity = {
  client: "claude-code",
  nativeSessionId: "native-1",
  clientPid: 4242,
  clientStartedAt: 1000,
  hostId: HOST
};
const IDENTITY: ObservedIdentity = {
  client: "claude-code",
  nativeSessionId: "native-1",
  pid: 4242,
  ppid: 1,
  hostId: HOST
};

test("the identity of a healthy slot verifies while another thread's registry is lost, and a lost own thread refuses it", async () => {
  const scopes: ThreadScope[] = [];
  // The lost thread reads as an invalid registry; the valid thread reads as ready with its healthy slot.
  const VIEW_BY_THREAD: Record<string, RegistryView> = {
    [LOST]: { status: "invalid", reason: "registry_lost" },
    [VALID]: {
      status: "ready",
      file: {
        version: 1,
        generation: 1,
        slots: { [slotKey(HEALTHY_BINDING)]: HEALTHY_BINDING }
      }
    }
  };
  const deps: IdentityDeps = {
    resolve: async () => RESOLVED,
    read: async (scope): Promise<RegistryView> => {
      scopes.push(scope);
      return VIEW_BY_THREAD[scope.threadId] as RegistryView;
    },
    probe: async () => ONLINE
  };
  const workspace = { id: WS, rootPath: ROOT } as unknown as WorkspaceInfo;
  assert.equal(
    await verifyIdentityIn(deps, workspace, VALID, AGENT, IDENTITY),
    true
  );
  assert.equal(
    await verifyIdentityIn(deps, workspace, LOST, AGENT, IDENTITY),
    false
  );
  assert.deepEqual(scopes, [
    { workspaceId: WS, threadId: VALID },
    { workspaceId: WS, threadId: LOST }
  ]);
});

test("a claim under another generation of a live owner stays refused while another thread's file is lost", async (t) => {
  const h = await harnessOf(t, LIVE);
  const before = await slotOf(h.dataDir, VALID);
  assert.notEqual(before.nativeSessionId, "");
  const session = { threadId: VALID, nativeSessionId: before.nativeSessionId };
  assert.equal(await h.owners.claim(ROOT, session, 3), false);
  const after = await slotOf(h.dataDir, VALID);
  assert.equal(after.owner.ownerToken, before.owner.ownerToken);
  assert.equal(after.owner.hostGeneration, 1);
  assert.equal(after.endedAt, undefined);
  assert.deepEqual(h.messages, []);
});

test("a claim under the owner's own generation keeps the owner while another thread's file is lost", async (t) => {
  const h = await harnessOf(t);
  const before = await slotOf(h.dataDir, VALID);
  assert.notEqual(before.nativeSessionId, "");
  const session = { threadId: VALID, nativeSessionId: before.nativeSessionId };
  assert.equal(await h.owners.claim(ROOT, session, 1), true);
  const after = await slotOf(h.dataDir, VALID);
  assert.equal(after.owner.ownerToken, before.owner.ownerToken);
});

test("a claim whose own thread cannot be read is refused and reported, and a session with no slot stays free", async (t) => {
  const h = await harnessOf(t);
  assert.equal(
    await h.owners.claim(
      ROOT,
      { threadId: LOST, nativeSessionId: "native-lost" },
      3
    ),
    false
  );
  assert.deepEqual(h.messages, [
    `thread ${WS}/${LOST} has an unreadable registry file, so the session is not reopened on the host: registry_lost`
  ]);
  assert.equal(
    await h.owners.claim(
      ROOT,
      { threadId: "thread-none", nativeSessionId: "native-none" },
      3
    ),
    true
  );
  assert.equal(h.messages.length, 1);
  await assertLostUntouched(h.dataDir);
});
