import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionBinding } from "../src/core/session-slots.js";
import { registerAgent } from "../src/core/workspace.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";
import { NOW } from "./daemon-session-fixtures.js";
import {
  EMPTY_TABLE,
  NATIVE,
  OWNER_BEFORE,
  PROFILE,
  TIMEOUT,
  ownerBinding,
  writeSlot
} from "./daemon-codex-copy-fixtures.js";
import {
  get,
  registered,
  send,
  startDaemon,
  workspaceWithThread,
  type Started
} from "./daemon-session-http-fixtures.js";

/** The workspace folder is not known until a scene exists, so the rows carry this mark and each check fills it in. */
const WORKSPACE_MARK = "<workspace>";

/** The line the view gives for an ended Codex session when the copy mode is no-daemon. */
const NO_DAEMON_LINE = `codex --cd "${WORKSPACE_MARK}" --no-daemon --enable wake_on_agent_messages resume ${NATIVE}`;

type SlotView = {
  profile: string;
  state: string;
  copyRemote?: true;
  copyCommand?: { text: string };
};

type Scene = {
  daemon: Started;
  workspaceId: string;
  threadId: string;
  root: string;
};

/** What the copy of the slot shows. An absent field reads as null, so the comparison is exact. */
type CopyShown = { copyRemote: true | null; copyCommand: string | null };

type Row = { name: string; saves: unknown[]; expected: CopyShown };

const OWNER: SessionBinding["owner"] = {
  ownerToken: OWNER_BEFORE,
  clientPid: 4242,
  clientStartedAt: 1000
};

/** Each row saves its settings through the route in order, then reads the copy the view gives. */
const ROWS: readonly Row[] = [
  {
    name: "a remote copy mode saved through the route",
    saves: [{ codex: { copyMode: "remote" } }],
    expected: { copyRemote: true, copyCommand: null }
  },
  {
    name: "a no-daemon copy mode saved through the route",
    saves: [{ codex: { copyMode: "no-daemon" } }],
    expected: { copyRemote: null, copyCommand: NO_DAEMON_LINE }
  },
  {
    name: "a remote copy mode replaced by no-daemon through the route",
    saves: [
      { codex: { copyMode: "remote" } },
      { codex: { copyMode: "no-daemon" } }
    ],
    expected: { copyRemote: null, copyCommand: NO_DAEMON_LINE }
  },
  {
    name: "no copy mode saved, which is the default",
    saves: [],
    expected: { copyRemote: null, copyCommand: NO_DAEMON_LINE }
  }
];

/**
 * A daemon with no copy mode override: the view reads the copy mode from the workspace settings file, as in
 * production. The Codex slot is ended, because its owner's process is not in the table.
 */
async function endedScene(t: {
  after(fn: () => unknown): void;
}): Promise<Scene> {
  const { root, info, threadId } = await workspaceWithThread();
  await registerAgent(root, {
    id: PROFILE,
    role: "developer",
    model: "gpt-6-luna",
    client: "codex",
    description: "Codex developer profile for the end-to-end copy mode test."
  });
  const holder: { services?: CodexHostServices } = {};
  const daemon = await startDaemon([], EMPTY_TABLE, { now: NOW }, (dataDir) => {
    const services = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      graceMs: 60_000,
      sweepMs: 60_000
    });
    holder.services = services;
    return services;
  });
  t.after(async () => {
    await holder.services?.hosts.shutdown();
    await daemon.close();
  });
  await registered(daemon, info);
  await writeSlot(
    daemon.dataDir,
    info.id,
    threadId,
    ownerBinding(info.id, threadId, OWNER)
  );
  return { daemon, workspaceId: info.id, threadId, root: info.rootPath };
}

async function saveSettings(scene: Scene, body: unknown): Promise<void> {
  const reply = await send(
    scene.daemon.baseUrl,
    "POST",
    `/api/workspaces/${scene.workspaceId}/settings`,
    body
  );
  assert.equal(reply.status, 200);
}

async function slotOf(scene: Scene): Promise<SlotView> {
  const reply = await get(
    scene.daemon.baseUrl,
    `/api/workspaces/${scene.workspaceId}/threads/${scene.threadId}/sessions`
  );
  assert.equal(reply.status, 200);
  const slot = (JSON.parse(reply.text) as { slots: SlotView[] }).slots.find(
    (candidate) => candidate.profile === PROFILE
  );
  assert.ok(slot);
  return slot;
}

for (const row of ROWS) {
  test(
    `an ended Codex session shows the copy for ${row.name}`,
    TIMEOUT,
    async (t) => {
      const scene = await endedScene(t);
      for (const body of row.saves) {
        await saveSettings(scene, body);
      }
      const slot = await slotOf(scene);
      assert.equal(slot.state, "ended");
      const expected = {
        copyRemote: row.expected.copyRemote,
        copyCommand:
          row.expected.copyCommand?.replace(WORKSPACE_MARK, scene.root) ?? null
      };
      assert.deepEqual(
        {
          // The remote copy is shown as the daemon-built line: its command is checked by the copy tests.
          // A present remote copy is shown as true; an absent one as null.
          copyRemote: Boolean(slot.copyRemote) || null,
          copyCommand: slot.copyCommand?.text ?? null
        },
        expected
      );
    }
  );
}
