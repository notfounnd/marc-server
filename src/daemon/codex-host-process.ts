/**
 * The processes of a workspace's Codex host: the App Server the daemon starts, the short-lived proxy the daemon uses
 * to prove the host answers, and the tree kill that stops a host. Nothing runs through a shell. A tree is killed only
 * by a plan built from a pid, and the caller proves that pid first, so a reused pid is never stopped.
 */
import type { ChildProcess } from "node:child_process";
import { openHostClient } from "./codex-host-websocket.js";
import { treeKillFor, turnSpawnOptionsFor } from "../core/process-tree-kill.js";
import {
  DEFAULT_TURN_PORTS,
  killTree,
  isSameProcess,
  type SpawnPort
} from "./supervision-turn-process.js";
import { listenUrlOf, posixPathOf } from "./codex-host-endpoint.js";

/** The longest one readiness proof may take, counted from its first attempt. */
export const PROBE_DEADLINE_MS = 10_000;

/** The pause between two readiness attempts. */
export const PROBE_RETRY_MS = 250;

/** The longest one `initialize` answer may take before the attempt counts as failed. */
export const PROBE_REQUEST_MS = 5_000;

/** The longest a stopped process may take to report its exit before the stop is left to the next check. */
export const EXIT_WAIT_MS = 10_000;

/** How the Codex executable is started. `leading` holds the arguments before the subcommand, empty in production. */
export type CodexHostLaunch = {
  command: string;
  leading: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
};

/**
 * The ports the host processes use. Tests inject fakes, so no test ever signals a real pid. Production passes the
 * real spawn, clock and tree kill (see PRODUCTION_HOST_PORTS).
 */
export type HostProcessPorts = {
  spawn: SpawnPort;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  platform: NodeJS.Platform;
  /** Stops the tree of a pid the caller has proven. */
  kill: (pid: number) => void;
};

/** The production ports: the real spawn, clock and tree kill of this platform. */
export const PRODUCTION_HOST_PORTS: HostProcessPorts = {
  spawn: DEFAULT_TURN_PORTS.spawn,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  platform: process.platform,
  kill: (pid) => killHost(process.platform, pid)
};

/** The arguments that start the App Server on an endpoint. */
export function hostArgsOf(
  launch: CodexHostLaunch,
  endpoint: string
): string[] {
  return [...launch.leading, "app-server", "--listen", listenUrlOf(endpoint)];
}

/**
 * Starts the App Server detached in its own tree, with no pipes to read: it logs nothing the daemon depends on, and
 * an unread pipe could block it. The process is the host's root, so its whole tree can be stopped as one.
 */
export function spawnHost(
  ports: HostProcessPorts,
  launch: CodexHostLaunch,
  endpoint: string
): ChildProcess {
  const child = ports.spawn(launch.command, hostArgsOf(launch, endpoint), {
    ...turnSpawnOptionsFor(ports.platform),
    cwd: launch.cwd,
    env: { ...launch.env },
    stdio: ["ignore", "ignore", "ignore"]
  });
  return ignoringSpawnErrors(child);
}

/** A child that fails to start emits `error`, and an unlistened error would end the daemon. The start is judged by the probe. */
function ignoringSpawnErrors(child: ChildProcess): ChildProcess {
  child.on("error", () => undefined);
  return child;
}

/** Proves the host answers on its endpoint: an `initialize` through the native proxy, retried until the deadline. */
export async function probeHost(
  ports: HostProcessPorts,
  launch: CodexHostLaunch,
  endpoint: string
): Promise<boolean> {
  const deadline = ports.now() + PROBE_DEADLINE_MS;
  return attemptUntil(ports, launch, endpoint, deadline);
}

/** Stops the tree of a host by its pid. The caller has proved that pid is the host it means. */
export function killHost(platform: NodeJS.Platform, pid: number): void {
  const planned = treeKillFor(pid, platform);
  if (planned.status === "refused") return;
  killTree(planned.plan);
}

/** Stops a process this module started, and resolves when it has exited or the wait has ended. */
export async function stopOwnedProcess(
  ports: HostProcessPorts,
  child: ChildProcess
): Promise<void> {
  const pid = child.pid;
  if (pid === undefined) return;
  if (!isSameProcess(child, pid)) return;
  ports.kill(pid);
  await waitForExit(child, EXIT_WAIT_MS);
}

/** Resolves on the child's exit, or after the wait, whichever comes first. A child that already exited resolves now. */
export function waitForExit(
  child: ChildProcess,
  waitMs: number
): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, waitMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function attemptUntil(
  ports: HostProcessPorts,
  launch: CodexHostLaunch,
  endpoint: string,
  deadline: number
): Promise<boolean> {
  if (await proxyInitializes(ports, launch, endpoint)) return true;
  if (ports.now() >= deadline) return false;
  await ports.sleep(PROBE_RETRY_MS);
  return attemptUntil(ports, launch, endpoint, deadline);
}

async function proxyInitializes(
  ports: HostProcessPorts,
  launch: CodexHostLaunch,
  endpoint: string
): Promise<boolean> {
  const child = ignoringSpawnErrors(
    ports.spawn(
      launch.command,
      [
        ...launch.leading,
        "app-server",
        "proxy",
        "--sock",
        posixPathOf(endpoint)
      ],
      {
        ...turnSpawnOptionsFor(ports.platform),
        cwd: launch.cwd,
        env: { ...launch.env },
        stdio: ["pipe", "pipe", "ignore"]
      }
    )
  );
  const answer = await initializeThrough(child);
  await stopOwnedProcess(ports, child);
  return answer;
}

async function initializeThrough(child: ChildProcess): Promise<boolean> {
  const { stdin, stdout } = child;
  if (stdin === null || stdout === null) return false;
  const client = await openHostClient(
    { input: stdout, output: stdin },
    {
      onNotification: () => undefined,
      onServerRequest: async () => ({
        error: {
          code: -32601,
          message: "the readiness probe handles no request"
        }
      })
    },
    { timeoutMs: PROBE_REQUEST_MS }
  ).catch(() => undefined);
  if (client === undefined) return false;
  try {
    await withTimeout(
      client.request("initialize", {
        clientInfo: { name: "marc-host-probe", version: "0" },
        capabilities: { experimentalApi: true }
      }),
      PROBE_REQUEST_MS
    );
    return true;
  } catch {
    return false;
  } finally {
    client.close();
  }
}

export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
}
