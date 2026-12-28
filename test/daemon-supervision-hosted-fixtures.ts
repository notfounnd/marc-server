import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import { appendMessageInWorkspace } from "../src/core/threads.js";
import { recallMemory } from "../src/core/workspace-memory.js";
import { registerAgent } from "../src/core/workspace.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { ChatMessage, WorkspaceInfo } from "../src/core/types.js";
import { loadDaemonConfig } from "../src/daemon/config.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "../src/daemon/codex-host-services.js";
import { createDaemonServer, type DaemonServer } from "../src/daemon/server.js";
import { createPermissionStore } from "../src/daemon/supervision-permission-store.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import { LIVE_TABLE } from "./daemon-codex-copy-fixtures.js";
import { CHAIN_NOT_INJECTED } from "./daemon-session-http-fixtures.js";
import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";
import { HOST, NOW, iso } from "./daemon-session-fixtures.js";
import {
  ARCHITECT,
  MARC_RUNTIME,
  TOKEN,
  registered,
  send,
  workspaceWithThread
} from "./daemon-session-http-fixtures.js";
import { removeWorkspace } from "./daemon-session-http-fixtures.js";

/** The hosted Codex profile that holds the slot. Its thread id is the mARC thread id, as the binding names it. */
export const CODEX = "codex-software-architect";

export const TIMEOUT = { timeout: 180_000 };

export const POLICY_BODY = {
  enabled: true,
  attemptCap: 2,
  pendingTtlMinutes: 1440
};

const MINUTE_MS = 60_000;

/** The supervisor's clock. The thread is set up at NOW and moved past the grace window once it is ready. */
export type Clock = { ms: number };

/** Per-test settings of the hosted daemon: the fake host's environment, and how long a human has to answer. */
export type HostedOptions = {
  hostEnv?: Record<string, string>;
  approvalWindowMs?: number;
  /** The idle grace of the hosts, when a test drives the TTL sweep itself. Defaults to a minute. */
  graceMs?: number;
};

/** A daemon with the real supervisor and the real turn runner, and a fake host that owns the Codex sessions. */
export type Hosted = {
  baseUrl: string;
  dataDir: string;
  clock: Clock;
  server: DaemonServer;
  services: CodexHostServices;
  close: () => Promise<void>;
};

export type HostedThread = {
  daemon: Hosted;
  info: WorkspaceInfo;
  root: string;
  threadId: string;
  base: string;
};

/**
 * Starts the daemon over a data directory. A restart passes the same directory, so the thread state and the
 * fake host's state file survive it.
 */
export async function startHosted(
  dataDir?: string,
  clock: Clock = { ms: NOW },
  processes: ProcessTablePort = LIVE_TABLE,
  options: HostedOptions = {}
): Promise<Hosted> {
  const directory =
    dataDir ?? (await fs.mkdtemp(path.join(os.tmpdir(), "marc-hosted-")));
  const config = await loadDaemonConfig({
    dataDir: directory,
    token: TOKEN,
    port: 0
  });
  const services = createDaemonCodexServices(directory, {
    socketBase: testSocketBase(directory),
    launch: fakeLaunchOf(directory, options.hostEnv),
    graceMs: options.graceMs ?? 60_000,
    sweepMs: 60_000,
    approvalWindowMs: options.approvalWindowMs
  });
  const server = await createDaemonServer(config, {
    codexHosts: services,
    memoryRecall: recallMemory,
    presence: {
      hostId: HOST,
      now: () => NOW,
      runAgents: async () => "[]",
      readCodexProcesses: async () => ({ status: "available", resumes: [] }),
      readClientChain: async () => CHAIN_NOT_INJECTED
    },
    registry: {
      now: () => iso(NOW),
      newOwnerToken: () => "hosted-owner",
      newSessionId: () => "hosted-session"
    },
    marcRuntime: () => MARC_RUNTIME,
    processes,
    // The permission store reads the same movable clock as the host's approval window, so one clock moves both.
    supervision: {
      now: () => iso(clock.ms),
      startedAt: clock.ms,
      permissions: createPermissionStore({ now: () => clock.ms })
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  let closing: Promise<void> | undefined;
  const stop = async (): Promise<void> => {
    await services.hosts.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await server.drainBackground();
  };
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    dataDir: directory,
    clock,
    server,
    services,
    close: () => {
      closing ??= stop();
      return closing;
    }
  };
}

/** The Codex native id of the hosted thread. It is never the mARC thread id, as in a real App Server. */
export const NATIVE_SESSION = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a6c";

/** Writes the fake host's state file: the thread it may resume is the Codex native id. */
export async function seedHostState(
  dataDir: string,
  nativeSessionId: string
): Promise<void> {
  const state = {
    nextThread: 1,
    nextTurn: 1,
    nextEntry: 1,
    threads: [nativeSessionId],
    held: {},
    queued: {}
  };
  await fs.writeFile(
    path.join(dataDir, "state.json"),
    JSON.stringify(state),
    "utf8"
  );
}

/**
 * A workspace, a thread, a hosted Codex architect whose slot the host owns and listens on, and the policy
 * on. The host has the thread open and subscribed, and the slot binding carries the host's generation.
 */
export async function hostedThread(
  t: TestContext,
  options: HostedOptions = {}
): Promise<HostedThread> {
  const ws = await workspaceWithThread();
  await registerAgent(ws.root, {
    id: CODEX,
    role: "architect",
    model: "gpt-6.1-sol",
    client: "codex",
    description: "Hosted Codex architect for the supervision end-to-end tests."
  });
  const daemon = await startHosted(undefined, undefined, undefined, options);
  t.after(() => daemon.close());
  t.after(() => removeWorkspace(ws.root));
  await registered(daemon, ws.info);
  await seedHostState(daemon.dataDir, NATIVE_SESSION);
  const opened = await daemon.services.open(ws.root, {
    kind: "resume",
    threadId: ws.threadId,
    nativeSessionId: NATIVE_SESSION
  });
  assert.equal(opened.status, "opened");
  const generation = daemon.services.generationOf(ws.root);
  assert.ok(generation !== undefined);
  await bindSlot(
    daemon.server,
    ws.info.id,
    ws.threadId,
    generation,
    NATIVE_SESSION
  );
  const base = `/api/workspaces/${ws.info.id}/threads/${ws.threadId}/activation`;
  await send(daemon.baseUrl, "PUT", `${base}/policy`, POLICY_BODY);
  daemon.clock.ms = NOW + 2 * MINUTE_MS;
  return { daemon, info: ws.info, root: ws.root, threadId: ws.threadId, base };
}

/** The hosted binding: owned by the host under its generation, named by the mARC thread id and its native id. */
export async function bindSlot(
  server: DaemonServer,
  workspaceId: string,
  threadId: string,
  hostGeneration: number,
  nativeSessionId: string
): Promise<void> {
  const binding: SessionBinding = {
    workspaceId,
    threadId,
    profile: CODEX,
    client: "codex",
    nativeSessionId,
    hostId: HOST,
    origin: "open",
    generation: 1,
    owner: {
      ownerToken: "hosted-owner-token",
      clientPid: 4242,
      clientStartedAt: 1000,
      hostGeneration
    },
    boundAt: iso(NOW),
    conflicts: []
  };
  await editWith(server, workspaceId, threadId, (file) => {
    file.slots[slotKey({ workspaceId, threadId, profile: CODEX })] = binding;
  });
}

/** Edits the thread state through the daemon's own store, in the same queue the supervisor uses. */
export async function editWith(
  server: DaemonServer,
  workspaceId: string,
  threadId: string,
  edit: (file: ThreadFile) => void
): Promise<void> {
  const result = await server.threads.update<boolean>(
    { workspaceId, threadId },
    (file) => {
      const next = structuredClone(file);
      edit(next);
      return { value: true, file: next };
    }
  );
  assert.equal(result.status, "done");
}

export async function editState(
  thread: HostedThread,
  edit: (file: ThreadFile) => void
): Promise<void> {
  await editWith(thread.daemon.server, thread.info.id, thread.threadId, edit);
}

export function stateFileOf(thread: HostedThread): string {
  return path.join(
    thread.daemon.dataDir,
    "threads",
    thread.info.id,
    `${thread.threadId}.json`
  );
}

export async function stateOf(thread: HostedThread): Promise<ThreadFile> {
  return JSON.parse(
    await fs.readFile(stateFileOf(thread), "utf8")
  ) as ThreadFile;
}

export async function recordsOf(
  thread: HostedThread
): Promise<SupervisionRecord[]> {
  return (await stateOf(thread)).supervision?.records ?? [];
}

/** The records a hosted delivery wrote. A process turn or a card is never among them. */
export async function hostedRecordsOf(
  thread: HostedThread
): Promise<SupervisionRecord[]> {
  return (await recordsOf(thread)).filter(
    (record) => record.turn?.hosted === true
  );
}

/** The number of planning cycles debited so far, read from the thread state. */
export async function planningCyclesOf(thread: HostedThread): Promise<number> {
  const planning = (await stateOf(thread)).activation?.stages.planning as
    | { cyclesUsed?: number }
    | undefined;
  return planning?.cyclesUsed ?? 0;
}

/** A mention of the hosted architect, written the way an agent writes it. The append is the change the watcher reads. */
export function mentionOf(
  thread: HostedThread,
  body?: string
): Promise<ChatMessage> {
  return appendMessageInWorkspace(thread.info, thread.threadId, {
    agentId: ARCHITECT,
    body: body ?? `Please review marc://@${CODEX} now.`,
    role: "architect"
  });
}

export function savePolicy(
  thread: HostedThread,
  enabled: boolean
): Promise<unknown> {
  return send(thread.daemon.baseUrl, "PUT", `${thread.base}/policy`, {
    ...POLICY_BODY,
    enabled
  });
}

export function pauseWorkspace(thread: HostedThread): Promise<unknown> {
  return send(
    thread.daemon.baseUrl,
    "POST",
    `/api/workspaces/${thread.info.id}/activation/pause`,
    {}
  );
}

/** Runs the supervisor's pass over every thread now, and waits until it is idle, so a negative check is final. */
export async function passSettled(thread: HostedThread): Promise<void> {
  await thread.daemon.server.supervision.passAll();
  await thread.daemon.server.supervision.idle();
}
