import { testSocketBase } from "./codex-host-socket-base.js";
import fs from "node:fs/promises";
import path from "node:path";
import type { TestContext } from "node:test";
import { codexRemoteCommandFor } from "../src/core/agent-launch.js";
import { registerAgent } from "../src/core/workspace.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { CodexResumeFact } from "../src/core/process-table.js";
import {
  endpointOf,
  socketKeyOf,
  listenUrlOf
} from "../src/daemon/codex-host-endpoint.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import {
  OS_PROCESS_TABLE,
  type ProcessTablePort
} from "../src/daemon/process-table-os.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";
import { HOST, NOW, iso } from "./daemon-session-fixtures.js";
import {
  registered,
  send,
  startDaemon,
  workspaceWithThread,
  type Started
} from "./daemon-session-http-fixtures.js";

export const PROFILE = "codex-dev";
export const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
export const OWNER_BEFORE = "owner-before";
/** The fixture registry hands out this owner token for every acquire. */
export const ROUTE_OWNER = "route-owner-token";
export const TIMEOUT = { timeout: 180_000 };

/** An empty table: the owner's process is gone, so an owner in it is ended. */
export const EMPTY_TABLE: ProcessTablePort = {
  list: async () => ({ status: "available", rows: [] })
};

/** A table with the owner's process alive, under the same start instant the owner recorded. */
export const LIVE_TABLE: ProcessTablePort = {
  list: async () => ({
    status: "available",
    rows: [{ pid: 4242, ppid: 1, startedAt: 1000 }]
  })
};

export type Holder = { services?: CodexHostServices };

export type Setup = {
  daemon: Started;
  workspaceId: string;
  threadId: string;
  root: string;
  holder: Holder;
  /** The daemon's clock. A test moves it past the presence cache window to see a new process table. */
  clock: { now: number };
};

export type SetupOptions = {
  table?: ProcessTablePort;
  copyMode?: "no-daemon" | "remote";
  launch?: (dataDir: string) => ReturnType<typeof fakeLaunchOf>;
  /** The idle grace of the hosts, when a test drives the TTL sweep itself. Defaults to a minute. */
  graceMs?: number;
  /** The native Codex resumes the host's table shows, so a live resume blocks the copy as it does in production. */
  resumes?: CodexResumeFact[];
};

export function ownerBinding(
  workspaceId: string,
  threadId: string,
  owner: SessionBinding["owner"]
): SessionBinding {
  return {
    workspaceId,
    threadId,
    profile: PROFILE,
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: HOST,
    origin: "open",
    generation: 1,
    owner,
    boundAt: iso(NOW),
    conflicts: []
  };
}

/**
 * A daemon with a registered Codex profile, a fake Codex host, and a slot the daemon's own registry reads as ended:
 * its owner's process is gone from the table.
 */
export async function setup(
  t: TestContext,
  options: SetupOptions
): Promise<Setup> {
  const { root, info, threadId } = await workspaceWithThread();
  await registerAgent(root, {
    id: PROFILE,
    role: "developer",
    model: "gpt-6-luna",
    client: "codex",
    description: "Codex developer profile for the remote copy route tests."
  });
  const holder: Holder = {};
  const clock = { now: NOW };
  // The presence reads the same operating-system table as the host registry, as in production, so a started host is
  // visible to the view. The owner's pid and start are not a live process, so the owner still reads as gone.
  const daemon = await startDaemon(
    [],
    options.table ?? OS_PROCESS_TABLE,
    clock,
    (dataDir) => {
      const services = createDaemonCodexServices(dataDir, {
        socketBase: testSocketBase(dataDir),
        launch: (options.launch ?? fakeLaunchOf)(dataDir),
        copyMode: async () => options.copyMode ?? "remote",
        graceMs: options.graceMs ?? 60_000,
        sweepMs: 60_000
      });
      holder.services = services;
      return services;
    },
    options.resumes ?? []
  );
  t.after(async () => {
    await holder.services?.hosts.shutdown();
    await daemon.close();
  });
  await registered(daemon, info);
  await seedThread(daemon.dataDir);
  const owner: SessionBinding["owner"] = {
    ownerToken: OWNER_BEFORE,
    clientPid: 4242,
    clientStartedAt: 1000
  };
  await writeSlot(
    daemon.dataDir,
    info.id,
    threadId,
    ownerBinding(info.id, threadId, owner)
  );
  return { daemon, workspaceId: info.id, threadId, root, holder, clock };
}

/**
 * The fake host keeps its threads in its state file, as Codex keeps its rollouts. The session the slot names is
 * one of them, so the host can resume it, and the open is the real one.
 */
export async function seedThread(dataDir: string): Promise<void> {
  const state = {
    nextThread: 1,
    nextTurn: 1,
    nextEntry: 1,
    threads: [NATIVE],
    held: {},
    queued: {}
  };
  await fs.writeFile(
    path.join(dataDir, "state.json"),
    JSON.stringify(state),
    "utf8"
  );
}

/** Writes a slot the way the registry keeps it: a versioned thread file, keyed by the slot. */
export async function writeSlot(
  dataDir: string,
  workspaceId: string,
  threadId: string,
  binding: SessionBinding
): Promise<void> {
  const directory = path.join(dataDir, "threads", workspaceId);
  await fs.mkdir(directory, { recursive: true });
  const key = slotKey({ workspaceId, threadId, profile: PROFILE });
  const file = {
    version: 1,
    generation: binding.generation,
    slots: { [key]: binding }
  };
  await fs.writeFile(
    path.join(directory, `${threadId}.json`),
    JSON.stringify(file),
    "utf8"
  );
}

export async function slotOf(s: Setup): Promise<SessionBinding> {
  const file = JSON.parse(
    await fs.readFile(
      path.join(
        s.daemon.dataDir,
        "threads",
        s.workspaceId,
        `${s.threadId}.json`
      ),
      "utf8"
    )
  ) as { slots: Record<string, SessionBinding> };
  return file.slots[
    slotKey({
      workspaceId: s.workspaceId,
      threadId: s.threadId,
      profile: PROFILE
    })
  ];
}

export function clickOf(s: Setup, body: unknown) {
  return send(
    s.daemon.baseUrl,
    "POST",
    `/api/workspaces/${s.workspaceId}/threads/${s.threadId}/codex-copy`,
    body
  );
}

/** The socket URL of the host that serves the workspace: the endpoint the copy must name. */
export function socketOf(s: Setup): string {
  const endpoint = endpointOf(
    testSocketBase(s.daemon.dataDir),
    socketKeyOf(s.daemon.dataDir, s.root, process.platform)
  );
  return listenUrlOf(endpoint);
}

/** The exact remote line the copy must give: the host's own endpoint and the registry's native id. */
export function lineOf(s: Setup): string {
  return codexRemoteCommandFor(socketOf(s), NATIVE, s.root);
}
