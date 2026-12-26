/**
 * The controlled probe of an opaque Codex shim. A shim whose target the table cannot read (a launcher binary
 * such as nvm's) is started only to learn its native child: `app-server --listen stdio://` with a temporary cwd and
 * a disposable CODEX_HOME, one `initialize`, and no thread and no model. The native process is the single
 * descendant that the table reports as native, with the same pid, start instant and path in two readings taken
 * after the handshake. Then the probe closes the stream, lets the tree leave, and ends any leftover by its verified pid. A found native stays found; a leftover is reported only when no native was found.
 * The turn itself never runs through the shim: it starts the native directly.
 */

import {
  spawn,
  type ChildProcess,
  type SpawnOptions
} from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  createAppServerClient,
  type AppServerClient
} from "./codex-app-server-client.js";
import { pathOpsOf } from "../core/codex-resolution.js";
import {
  verifiedDescendantRowsOf,
  type ExecutableRow,
  type ExecutableTableRead
} from "../core/process-table.js";
import { turnSpawnOptionsFor } from "../core/process-tree-kill.js";
import { STOP_GRACE_MS } from "../core/activation-turn-timeout.js";
import { killProcessTree } from "./supervision-turn-lifecycle.js";
import { executableTableOf } from "./process-table-os.js";

/** The longest the whole probe may take, from the spawn to the verified exit of its tree. */
export const PROBE_TIMEOUT_MS = 15_000;

/** How long the probe reads the table again after the root exits, so a descendant still exiting can leave. */
export const LEAVE_WINDOW_MS = 5_000;

/** The gap between two table readings of the leave window. */
export const LEAVE_READ_GAP_MS = 200;

const APP_SERVER_ARGS = ["app-server", "--listen", "stdio://"];
const INITIALIZE = {
  clientInfo: { name: "marc-probe", version: "0" },
  capabilities: {}
};

export type ProbeCode =
  | "probe_failed"
  | "probe_timeout"
  | "probe_ambiguous"
  | "probe_tree_left";

export type OpaqueProbeResult =
  | { status: "found"; nativePath: string }
  | { status: "diagnostic"; code: ProbeCode; detail: string };

export type OpaqueProbeInput = {
  shimPath: string;
  platform: NodeJS.Platform;
  /** The environment the turn would run with, without any managed-install variable. */
  env: Readonly<Record<string, string | undefined>>;
  /** True when the table reads the path as a native Codex binary. */
  isNative(path: string): Promise<boolean>;
};

/** The effects of the probe. Tests inject fakes; production starts processes and reads the table. */
export type OpaqueProbePorts = {
  spawn(
    command: string,
    args: readonly string[],
    options: SpawnOptions
  ): ChildProcess;
  table(): Promise<ExecutableTableRead>;
  makeTempDir(): Promise<string>;
  /** Creates one folder with its parents. The probe creates its disposable CODEX_HOME before it starts the shim. */
  makeDir(path: string): Promise<void>;
  removeDir(path: string): Promise<void>;
  /** Ends a process tree that the probe started, by the root child. */
  killTree(child: ChildProcess, pid: number): void;
  /** Ends one leftover process by its pid, which the probe verified by pid and start instant first. */
  killPid(pid: number): void;
  setTimer(fire: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
};

/** The disposable CODEX_HOME folder of the probe, under its temporary root, removed with the root. */
const CODEX_HOME_FOLDER = "codex-home";

/**
 * Runs the probe in a temporary folder that is removed afterwards, whatever the outcome. The disposable CODEX_HOME is
 * created before the shim starts: a shim that writes its state into a missing folder fails the probe, not the turn.
 */
export async function probeOpaqueShim(
  input: OpaqueProbeInput,
  ports: OpaqueProbePorts
): Promise<OpaqueProbeResult> {
  const tempRoot = await ports.makeTempDir();
  try {
    const home = pathOpsOf(input.platform).join(tempRoot, CODEX_HOME_FOLDER);
    if (!(await madeDir(ports, home))) {
      return probeFailed(
        "the disposable CODEX_HOME folder could not be created"
      );
    }
    return await probeIn(tempRoot, input, ports);
  } finally {
    await ports.removeDir(tempRoot);
  }
}

async function madeDir(
  ports: OpaqueProbePorts,
  path: string
): Promise<boolean> {
  try {
    await ports.makeDir(path);
    return true;
  } catch {
    return false;
  }
}

async function probeIn(
  tempRoot: string,
  input: OpaqueProbeInput,
  ports: OpaqueProbePorts
): Promise<OpaqueProbeResult> {
  const ops = pathOpsOf(input.platform);
  const child = ports.spawn(input.shimPath, APP_SERVER_ARGS, {
    ...turnSpawnOptionsFor(input.platform),
    cwd: tempRoot,
    env: { ...input.env, CODEX_HOME: ops.join(tempRoot, CODEX_HOME_FOLDER) },
    stdio: ["pipe", "pipe", "pipe"]
  });
  const pid = await pidOf(child);
  if (pid === undefined) return probeFailed("the probe process did not start");
  let timer: unknown;
  const timeout = new Promise<OpaqueProbeResult>((resolve) => {
    timer = ports.setTimer(() => {
      if (hasExited(child)) return resolve(probeTimedOut());
      ports.killTree(child, pid);
      resolve(probeTimedOut());
    }, PROBE_TIMEOUT_MS);
  });
  const result = await Promise.race([
    runProbe(child, pid, input, ports),
    timeout
  ]);
  ports.clearTimer(timer);
  return result;
}

async function runProbe(
  child: ChildProcess,
  pid: number,
  input: OpaqueProbeInput,
  ports: OpaqueProbePorts
): Promise<OpaqueProbeResult> {
  const client = clientOf(child);
  if (client === undefined) {
    return stopped(child, pid, [], undefined, ports, probeFailed("no streams"));
  }
  const handshake = await initialized(client);
  if (!handshake) {
    return stopped(
      child,
      pid,
      [],
      client,
      ports,
      probeFailed("initialize failed")
    );
  }
  const first = await ports.table();
  const second = await ports.table();
  const firstRows = rowsOf(first);
  const secondRows = rowsOf(second);
  if (firstRows === undefined || secondRows === undefined) {
    return stopped(
      child,
      pid,
      [],
      client,
      ports,
      probeFailed("table unreadable")
    );
  }
  const observed = verifiedDescendantRowsOf(firstRows, pid);
  const native = await nativeChildOf(observed, firstRows, secondRows, input);
  return stopped(child, pid, observed, client, ports, native);
}

/**
 * The one native child of the probe: a descendant with a path, the same pid, start instant and path in both
 * readings, and a native path by the table. Zero or several distinct native paths are ambiguous, so none is used.
 */
async function nativeChildOf(
  observed: readonly ExecutableRow[],
  first: readonly ExecutableRow[],
  second: readonly ExecutableRow[],
  input: OpaqueProbeInput
): Promise<OpaqueProbeResult> {
  const stable: string[] = [];
  for (const row of observed) {
    if (row.executablePath === undefined || row.startedAt === undefined)
      continue;
    if (!stableIn(second, row)) continue;
    if (await input.isNative(row.executablePath)) {
      stable.push(row.executablePath);
    }
  }
  const unique = [...new Set(stable)];
  if (unique.length === 1) return { status: "found", nativePath: unique[0] };
  return {
    status: "diagnostic",
    code: "probe_ambiguous",
    detail: `${unique.length} native descendants, expected one (${first.length} rows read)`
  };
}

function stableIn(rows: readonly ExecutableRow[], row: ExecutableRow): boolean {
  return rows.some(
    (other) =>
      other.pid === row.pid &&
      other.startedAt === row.startedAt &&
      other.executablePath === row.executablePath
  );
}

/**
 * Closes the stream, waits for the root to exit within the grace period, and lets the observed tree leave.
 * A row still present when the leave window ends is a leftover: it is ended only by its verified pid and start
 * instant. A found native stays found, because the turn starts from the daemon's resolution and not from this tree.
 * Without a native, the leftover is reported as probe_tree_left, so the refusal names the processes that were ended.
 */
async function stopped(
  child: ChildProcess,
  pid: number,
  observed: readonly ExecutableRow[],
  client: AppServerClient | undefined,
  ports: OpaqueProbePorts,
  result: OpaqueProbeResult
): Promise<OpaqueProbeResult> {
  client?.close();
  child.stdin?.end();
  await waitForExit(child, ports);
  if (!hasExited(child)) ports.killTree(child, pid);
  let closed = false;
  const window = ports.setTimer(() => (closed = true), LEAVE_WINDOW_MS);
  const leftovers = await readUntilLeft(observed, ports, () => closed);
  ports.clearTimer(window);
  if (leftovers.length === 0) return result;
  for (const row of leftovers) ports.killPid(row.pid);
  if (result.status === "found") return result;
  return {
    status: "diagnostic",
    code: "probe_tree_left",
    detail: `${leftovers.length} probe processes were still running after the stream closed`
  };
}

/**
 * The observed rows still present when the leave window ends. A descendant still exiting when the root exits is not
 * a leftover: the table is read again after each short gap, and the last reading, taken once the window has closed,
 * decides which rows are left.
 */
async function readUntilLeft(
  observed: readonly ExecutableRow[],
  ports: OpaqueProbePorts,
  isClosed: () => boolean
): Promise<ExecutableRow[]> {
  const after = rowsOf(await ports.table()) ?? [];
  const left = observed.filter((row) => stableIn(after, row));
  if (left.length === 0 || isClosed()) return left;
  await new Promise<void>((resolve) => {
    ports.setTimer(() => resolve(), LEAVE_READ_GAP_MS);
  });
  return readUntilLeft(observed, ports, isClosed);
}

function waitForExit(
  child: ChildProcess,
  ports: OpaqueProbePorts
): Promise<void> {
  if (hasExited(child)) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = ports.setTimer(() => resolve(), STOP_GRACE_MS);
    child.once("exit", () => {
      ports.clearTimer(timer);
      resolve();
    });
  });
}

function clientOf(child: ChildProcess): AppServerClient | undefined {
  const input = child.stdout;
  const output = child.stdin;
  if (input === null || output === null) return undefined;
  return createAppServerClient({
    input,
    output,
    onNotification: () => undefined,
    onServerRequest: async () => ({
      error: { code: -32601, message: "the probe answers no request" }
    })
  });
}

function initialized(client: AppServerClient): Promise<boolean> {
  return client.request("initialize", INITIALIZE).then(
    () => true,
    () => false
  );
}

function rowsOf(read: ExecutableTableRead): ExecutableRow[] | undefined {
  if (read.status !== "available") return undefined;
  return read.rows;
}

function pidOf(child: ChildProcess): Promise<number | undefined> {
  return new Promise((resolve) => {
    child.once("spawn", () => resolve(child.pid));
    child.once("error", () => resolve(undefined));
  });
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function probeFailed(detail: string): OpaqueProbeResult {
  return { status: "diagnostic", code: "probe_failed", detail };
}

function probeTimedOut(): OpaqueProbeResult {
  return {
    status: "diagnostic",
    code: "probe_timeout",
    detail: `the probe did not finish within ${PROBE_TIMEOUT_MS} ms`
  };
}

/** The production effects: real processes, the operating system's table, and a temporary folder under the OS temp. */
export const NODE_PROBE_PORTS: OpaqueProbePorts = {
  spawn: (command, args, options) => spawn(command, [...args], options),
  table: executableTableOf,
  makeTempDir: () => mkdtemp(`${tmpdir()}/marc-codex-probe-`),
  makeDir: async (path) => {
    await mkdir(path, { recursive: true });
  },
  removeDir: async (path) => {
    await rm(path, { recursive: true, force: true }).catch(() => undefined);
  },
  killTree: (child, pid) => killProcessTree(child, pid),
  killPid: (pid) => {
    try {
      process.kill(pid);
    } catch {
      return;
    }
  },
  setTimer: (fire, ms) => setTimeout(fire, ms),
  clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout)
};
