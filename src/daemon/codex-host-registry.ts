/**
 * The daemon's registry of Codex hosts, one per workspace. It starts a host on demand and reports it ready only after
 * the host answers and the controller has its link and its sessions. It records the host's identity before the probe,
 * so a daemon that dies mid-start leaves nothing unrecorded. It stops idle hosts without orphans. Before a start it
 * reconciles the record a previous daemon left, so no second host runs beside one it could not prove gone.
 */
import type { ChildProcess } from "node:child_process";
import path from "node:path";
import type { HostSession } from "../core/codex-host-record.js";
import {
  HOST_IDLE_GRACE_MS,
  HOST_SWEEP_MS,
  NO_HOST_USE,
  type HostPhase,
  type HostUse
} from "../core/codex-host-policy.js";
import type { ProcessTablePort } from "./process-table-os.js";
import {
  checkSocketOf,
  recordFileOf,
  socketEndpointOf,
  workspaceKeyOf
} from "./codex-host-endpoint.js";
import {
  clearStaleEndpoint,
  readHostRecord
} from "./codex-host-record-file.js";
import { reportStopFault } from "./codex-host-report.js";
import {
  blockingRefusal,
  reconcileAll,
  reconcileDepsOf,
  type ReconcileReport
} from "./codex-host-reconcile.js";
import {
  spawnHost,
  stopOwnedProcess,
  type CodexHostLaunch,
  type HostProcessPorts
} from "./codex-host-process.js";
import type { CodexHostLaunchPort } from "./codex-host-launch.js";
import { executableSignatureOf, hostReuseOf } from "./codex-host-reuse.js";
import {
  applyEvent,
  hasExited,
  identityOf,
  readyOf,
  refusalOf,
  setSession,
  writeEntryRecord,
  type HostAnswer,
  type HostEntry,
  type HostStartInfo,
  type Identity,
  type ReadyAnswer
} from "./codex-host-entry.js";
import { createSweeper } from "./codex-host-sweep.js";
import { viewOfKey, type EntryView } from "./codex-host-view.js";

export type {
  HostAnswer,
  HostReady,
  HostRefused,
  HostStartInfo,
  ReadyAnswer
} from "./codex-host-entry.js";
export type {
  ReconcileOutcome,
  ReconcileReport
} from "./codex-host-reconcile.js";

/** The clock ports the registry needs on top of the process ports. */
export type CodexHostRegistryPorts = HostProcessPorts & {
  setTimer: (fire: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
};

/** What the controller does with a host: it links to it when it is up, and forgets it when it stops. */
export type CodexHostHooks = {
  onReady(info: HostStartInfo): Promise<ReadyAnswer>;
  /** Resolves once the controller has closed its link, so a shutdown can wait for the proxy to end. */
  onStopped(workspaceKey: string): Promise<void>;
};

export type CodexHostRegistryDeps = {
  /** The daemon's data directory, which holds the record file of each workspace's host. */
  dataDir: string;
  /** Where the sockets go. Kept short so the socket path fits the limit. */
  socket: { base: string; platform: NodeJS.Platform };
  ports: CodexHostRegistryPorts;
  table: ProcessTablePort;
  launch: CodexHostLaunchPort;
  /** Proves a started host answers. Production runs the real proxy probe; tests inject a fake. */
  probe: (launch: CodexHostLaunch, endpoint: string) => Promise<boolean>;
  /** The consumers of one host, read at each sweep. Without it, nothing is attached. */
  usageOf?: (workspaceKey: string, endpoint: string) => Promise<HostUse>;
  hooks?: CodexHostHooks;
  graceMs?: number;
  sweepMs?: number;
};

export type CodexHostRegistry = {
  /** Returns the workspace's host, starting it on demand. A refusal names its reason, and starts nothing. */
  ensure(workspaceRoot: string): Promise<HostAnswer>;
  /**
   * Records a thread the host opened, so a new generation reopens it. Sessions are told apart by their native id. With
   * `listed` false it forgets the thread, in the same serialized write of the host record, so a thread the host no
   * longer may keep is not tried again.
   */
  recordSession(root: string, pair: HostSession, keep?: boolean): Promise<void>;
  /** Stops each ready host that has been idle for the grace period, and nothing that is in use. */
  sweep(): Promise<void>;
  /** Reconciles every record a previous daemon left, so no host outlives the daemon that started it. */
  reconcile(): Promise<ReconcileReport[]>;
  /** Stops every host this registry started. */
  shutdown(): Promise<void>;
  phaseOf(workspaceRoot: string): HostPhase;
  /** The phase and generation of the workspace's entry, or undefined when the key has none. */
  entryViewOf(workspaceRoot: string): EntryView | undefined;
};

const NO_HOOKS: CodexHostHooks = {
  onReady: async () => ({ status: "ready" }),
  onStopped: async () => undefined
};

/** The registry the daemon uses: one entry per workspace, all reading and writing under the data directory. */
export function createCodexHostRegistry(
  deps: CodexHostRegistryDeps
): CodexHostRegistry {
  const entries = new Map<string, HostEntry>();
  const hooks = deps.hooks ?? NO_HOOKS;
  const usageOf = deps.usageOf ?? (async () => NO_HOST_USE);
  const reuse = hostReuseOf(deps.launch, usageOf, stopEntry, start);
  const reconcileDeps = reconcileDepsOf(deps);
  const failStart = refusalOf(deps.dataDir);
  /** The controller's closes still running, which a shutdown waits for. */
  const closing = new Set<Promise<void>>();
  const sweeper = createSweeper({
    entries: () => entries.values(),
    usageOf,
    stop: (entry) => stopEntry(entry),
    now: deps.ports.now,
    setTimer: deps.ports.setTimer,
    clearTimer: deps.ports.clearTimer,
    graceMs: deps.graceMs ?? HOST_IDLE_GRACE_MS,
    sweepMs: deps.sweepMs ?? HOST_SWEEP_MS
  });

  function entryOf(root: string): HostEntry {
    const key = workspaceKeyOf(root, deps.ports.platform);
    const existing = entries.get(key);
    if (existing !== undefined) return existing;
    const created: HostEntry = {
      root: path.resolve(root),
      key,
      endpoint: socketEndpointOf(deps.socket, deps.dataDir, root),
      phase: "absent",
      generation: 0,
      sessions: []
    };
    entries.set(key, created);
    return created;
  }

  async function ensure(workspaceRoot: string): Promise<HostAnswer> {
    const entry = entryOf(workspaceRoot);
    if (entry.phase === "ready")
      return reuse(entry, () => ensure(workspaceRoot));
    if (entry.starting !== undefined) return entry.starting;
    if (entry.stopping !== undefined) {
      await entry.stopping;
      return ensure(workspaceRoot);
    }
    entry.starting = start(entry).finally(() => {
      entry.starting = undefined;
    });
    return entry.starting;
  }

  async function recordSession(
    workspaceRoot: string,
    session: HostSession,
    keep = true
  ): Promise<void> {
    const entry = entryOf(workspaceRoot);
    if (!setSession(entry, session, keep)) return;
    await writeEntryRecord(
      deps.dataDir,
      entry,
      entry.generation,
      entry.identity
    );
  }

  async function start(entry: HostEntry): Promise<HostAnswer> {
    const endpoint = await checkSocketOf(deps.socket.base, entry.endpoint);
    if (endpoint.status === "refused") return endpoint;
    const launch = await deps.launch.resolve(entry.root);
    if (launch.status === "refused") return launch;
    entry.native = launch.native;
    entry.executable = await executableSignatureOf(launch.launch.command);
    if (entry.recording !== undefined) await entry.recording;
    const previous = await readHostRecord(
      recordFileOf(deps.dataDir, entry.key)
    );
    const blocked = await blockingRefusal(
      reconcileDeps,
      recordFileOf(deps.dataDir, entry.key),
      previous
    );
    if (blocked !== undefined) return blocked;
    entry.sessions = [...(previous?.sessions ?? [])];
    applyEvent(entry, "start");
    const generation =
      Math.max(entry.generation, previous?.generation ?? 0) + 1;
    return boot(entry, launch.launch, generation);
  }

  async function boot(
    entry: HostEntry,
    launch: CodexHostLaunch,
    generation: number
  ): Promise<HostAnswer> {
    await clearStaleEndpoint(entry.endpoint);
    const child = spawnHost(deps.ports, launch, entry.endpoint);
    if (child.pid === undefined) {
      return failStart(entry, generation, "host_not_started");
    }
    const identity = await identityOf(deps.table, child);
    if (identity === undefined) {
      await stopOwnedProcess(deps.ports, child);
      return failStart(entry, generation, "host_identity_unknown");
    }
    await writeEntryRecord(deps.dataDir, entry, generation, identity);
    const answered = await deps.probe(launch, entry.endpoint);
    if (!answered) {
      await stopOwnedProcess(deps.ports, child);
      return failStart(entry, generation, "host_not_ready");
    }
    const linked = await hooks.onReady({
      root: entry.root,
      workspaceKey: entry.key,
      endpoint: entry.endpoint,
      generation,
      launch,
      sessions: [...entry.sessions]
    });
    if (linked.status === "refused") {
      await stopOwnedProcess(deps.ports, child);
      return failStart(entry, generation, linked.reason);
    }
    attach(entry, child, generation, identity);
    applyEvent(entry, "ready");
    sweeper.arm();
    return readyOf(entry);
  }

  function attach(
    entry: HostEntry,
    child: ChildProcess,
    generation: number,
    identity: Identity
  ): void {
    entry.child = child;
    entry.identity = identity;
    entry.generation = generation;
    child.once("exit", () => onExit(entry, child));
  }

  function onExit(entry: HostEntry, child: ChildProcess): void {
    if (entry.child !== child) return;
    detach(entry);
    applyEvent(entry, "exited");
    entry.recording = writeEntryRecord(
      deps.dataDir,
      entry,
      entry.generation,
      undefined
    ).catch(() => undefined);
  }

  function detach(entry: HostEntry): void {
    entry.child = undefined;
    entry.identity = undefined;
    entry.idleSince = undefined;
    const done = hooks.onStopped(entry.key).catch(reportStopFault);
    closing.add(done);
    void done.finally(() => closing.delete(done));
  }

  async function stopEntry(entry: HostEntry): Promise<void> {
    const child = entry.child;
    if (child === undefined) return;
    if (entry.phase === "ready") applyEvent(entry, "stop");
    const stopping = stopChild(entry, child);
    entry.stopping = stopping.finally(() => {
      entry.stopping = undefined;
    });
    await entry.stopping;
  }

  async function stopChild(
    entry: HostEntry,
    child: ChildProcess
  ): Promise<void> {
    await stopOwnedProcess(deps.ports, child);
    if (entry.recording !== undefined) await entry.recording;
    if (entry.child !== child) return;
    detach(entry);
    entry.phase = "absent";
    if (!hasExited(child)) return;
    await writeEntryRecord(deps.dataDir, entry, entry.generation, undefined);
  }

  async function shutdown(): Promise<void> {
    sweeper.cancel();
    const live = [...entries.values()].filter(
      (entry) => entry.child !== undefined
    );
    await Promise.all(live.map(stopEntry));
    await Promise.all([...closing]);
  }

  function phaseOf(workspaceRoot: string): HostPhase {
    const key = workspaceKeyOf(workspaceRoot, deps.ports.platform);
    return entries.get(key)?.phase ?? "absent";
  }

  return {
    ensure,
    recordSession,
    sweep: sweeper.sweep,
    reconcile: () => reconcileAll(reconcileDeps),
    shutdown,
    phaseOf,
    entryViewOf: (workspaceRoot) =>
      viewOfKey(entries, workspaceRoot, deps.ports.platform)
  };
}
