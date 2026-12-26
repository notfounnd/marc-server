// A fake operating system for the Codex host registry tests. Processes, the process table, the readiness probe and the
// timers are declared data: each mode is a row of a dispatch table, chosen by a plain field the test sets. Every kill
// lands here, so no test can signal a real pid.
import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import type {
  ProcessTableRead,
  ProcessRow
} from "../src/core/process-table.js";
import type { CodexHostRegistryPorts } from "../src/daemon/codex-host-registry.js";
import {
  createCodexHostRegistry,
  type CodexHostRegistry,
  type HostAnswer,
  type HostReady,
  type HostRefused
} from "../src/daemon/codex-host-registry.js";
import type { CodexHostLaunch } from "../src/daemon/codex-host-process.js";
import type {
  CodexHostLaunchPort,
  CodexHostLaunchResult
} from "../src/daemon/codex-host-launch.js";
import {
  recordFileOf,
  workspaceKeyOf
} from "../src/daemon/codex-host-endpoint.js";
import { NO_HOST_USE, type HostUse } from "../src/core/codex-host-policy.js";

/** The workspace every host test uses. Its key is computed with the platform the fake ports declare. */
export const ROOT = "/work/marc-fake";
export const PLATFORM = "linux";

/** Grace and sweep periods the tests use, short so they read as steps. */
export const TEST_GRACE_MS = 1_000;
export const TEST_SWEEP_MS = 500;

/** The table modes: a readable table, or one that cannot prove anything. */
export type TableMode = "readable" | "broken";

/** The start-instant modes: the reader learns the instant, or the listing omits it. */
export type StartMode = "read" | "omitted";

/** The launch modes: the CLI resolves, or it is missing. */
export type LaunchMode = "ready" | "refused";

export type FakeChild = EventEmitter & {
  pid: number;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
};

export type FakeWorld = {
  now: number;
  nextPid: number;
  /** The process table: every live process, with its start instant when the reader can learn it. */
  processes: Map<number, { startedAt: number | undefined }>;
  children: Map<number, FakeChild>;
  spawned: { command: string; args: readonly string[] }[];
  killed: number[];
  timers: { handle: object; fire: () => void; ms: number }[];
  probeAnswer: boolean;
  tableMode: TableMode;
  startMode: StartMode;
  launchMode: LaunchMode;
  usage: HostUse;
};

export function newWorld(): FakeWorld {
  return {
    now: 1_000_000,
    nextPid: 5000,
    processes: new Map(),
    children: new Map(),
    spawned: [],
    killed: [],
    timers: [],
    probeAnswer: true,
    tableMode: "readable",
    startMode: "read",
    launchMode: "ready",
    usage: NO_HOST_USE
  };
}

const LISTING: Readonly<
  Record<TableMode, (world: FakeWorld) => ProcessTableRead>
> = {
  readable: (world) => ({
    status: "available",
    rows: [...world.processes].map(
      ([pid, info]): ProcessRow => ({
        pid,
        ppid: 1,
        startedAt: info.startedAt
      })
    )
  }),
  broken: () => ({ status: "unavailable", reason: "fake_unreadable" })
};

const START_INSTANT: Readonly<
  Record<StartMode, (pid: number) => number | undefined>
> = {
  read: (pid) => 1_000 + pid,
  omitted: () => undefined
};

const LAUNCH: Readonly<
  Record<LaunchMode, (root: string) => CodexHostLaunchResult>
> = {
  ready: (root) => ({
    status: "ready",
    native: { nativePath: "codex", packageEnv: {} },
    launch: { command: "codex", leading: [], cwd: root, env: {} }
  }),
  refused: () => ({ status: "refused", reason: "codex_cli_missing" })
};

/** The process table of the fake machine, in the shape the registry reads. */
export function tableOf(world: FakeWorld): ProcessTablePort {
  return { list: async () => LISTING[world.tableMode](world) };
}

/** The registry ports of the fake machine. The spawned child is listed at once, so the identity check passes. */
export function portsOf(world: FakeWorld): CodexHostRegistryPorts {
  return {
    spawn: (command, args) => spawnFake(world, command, args),
    now: () => world.now,
    sleep: async () => undefined,
    platform: "linux",
    kill: (pid) => killFake(world, pid),
    setTimer: (fire, ms) => {
      const handle = {};
      world.timers.push({ handle, fire, ms });
      return handle;
    },
    clearTimer: (handle) => {
      world.timers = world.timers.filter((timer) => timer.handle !== handle);
    }
  };
}

/** A launch port that resolves according to the world's launch mode. */
export function launchOf(world: FakeWorld): CodexHostLaunchPort {
  return {
    resolve: async (workspaceRoot): Promise<CodexHostLaunchResult> =>
      LAUNCH[world.launchMode](workspaceRoot)
  };
}

/** Crashes a live process: it leaves the table and its child emits exit, as an unexpected death does. */
export function crash(world: FakeWorld, pid: number): void {
  world.processes.delete(pid);
  endChild(world, pid, 1);
}

function spawnFake(
  world: FakeWorld,
  command: string,
  args: readonly string[]
): ChildProcess {
  const pid = world.nextPid;
  world.nextPid += 1;
  world.processes.set(pid, { startedAt: START_INSTANT[world.startMode](pid) });
  world.spawned.push({ command, args });
  const child: FakeChild = Object.assign(new EventEmitter(), {
    pid,
    exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null
  });
  world.children.set(pid, child);
  return child as unknown as ChildProcess;
}

function killFake(world: FakeWorld, pid: number): void {
  world.killed.push(pid);
  world.processes.delete(pid);
  endChild(world, pid, 0);
}

/** Ends a spawned child, so its handle reports the exit and its exit listeners run. */
function endChild(world: FakeWorld, pid: number, code: number): void {
  const child = requireChild(world, pid);
  child.exitCode = code;
  child.emit("exit", code, null);
}

/** The spawned child of a pid. A signal aimed at any other pid is a test error, so it fails here. */
function requireChild(world: FakeWorld, pid: number): FakeChild {
  const child = world.children.get(pid);
  assert.ok(child !== undefined, `the fake machine spawned pid ${pid}`);
  return child;
}

export type ProbeFn = (
  launch: CodexHostLaunch,
  endpoint: string
) => Promise<boolean>;

/** The probe of the fake machine: it answers as the world says. */
export function probeFrom(world: FakeWorld): ProbeFn {
  return async () => world.probeAnswer;
}

/** A registry over the fake machine, with the test grace and sweep periods. */
export function registryOf(
  world: FakeWorld,
  dataDir: string,
  probe: ProbeFn = probeFrom(world),
  socketBase: string = testSocketBase(dataDir)
): CodexHostRegistry {
  return createCodexHostRegistry({
    dataDir,
    socket: { base: socketBase, platform: PLATFORM },
    ports: portsOf(world),
    table: tableOf(world),
    launch: launchOf(world),
    probe,
    usageOf: async () => world.usage,
    graceMs: TEST_GRACE_MS,
    sweepMs: TEST_SWEEP_MS
  });
}

const dirs: string[] = [];

/** A fresh data directory, removed by cleanDirs in the test file's `after`. */
export function dirOf(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marc-codex-host-"));
  dirs.push(dir);
  return dir;
}

/**
 * Removes the test directories. Windows keeps a handle on a file a closed daemon store still watches, so a directory the
 * system still holds is left in the temporary folder, and the cleanup does not fail the test for it.
 */
export function cleanDirs(): void {
  for (const dir of dirs) {
    try {
      fs.rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200
      });
    } catch {
      continue;
    }
  }
}

/** The answer read as ready. The assertion fails first when it is a refusal. */
export function expectReady(answer: HostAnswer): HostReady {
  assert.equal(answer.status, "ready");
  return answer as HostReady;
}

/** The answer read as refused. The assertion fails first when it is ready. */
export function expectRefused(answer: HostAnswer): HostRefused {
  assert.equal(answer.status, "refused");
  return answer as HostRefused;
}

/** The record file of the test workspace under a data directory. */
export function recordPathOf(dataDir: string): string {
  return recordFileOf(dataDir, workspaceKeyOf(ROOT, PLATFORM));
}

/** The pid of the first process the fake machine spawned. */
export function firstPidOf(world: FakeWorld): number {
  return [...world.children.keys()][0];
}

/** The pid of the process the fake machine spawned at the given position. */
export function pidAt(world: FakeWorld, position: number): number {
  return [...world.children.keys()][position];
}
