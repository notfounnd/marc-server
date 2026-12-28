import { execFile } from "node:child_process";
import {
  type ChainLink,
  type ChainReading,
  type Ordering
} from "./client-ancestor.js";
import {
  clientKindOf,
  isScriptHostOf,
  type ExecutableFact,
  type ScriptFact
} from "./client-kind.js";
import { scriptsOfArguments, splitCommandLine } from "./command-line.js";
import {
  bootIdOf,
  imageOfComm,
  NODE_PROC_PORT,
  parseCmdline,
  parseProcStat,
  type ProcPort
} from "./linux-proc.js";
import { ANCESTOR_LEVELS } from "./process-table.js";
import { encodedScriptOf, parseWindowsChain } from "./client-chain-windows.js";

/** The longest a process listing may take before its reading counts as unavailable. */
export const PROCESS_TABLE_TIMEOUT_MS = 10_000;

/**
 * The longest a client chain read may take. One PowerShell query measured about 300 ms with its start; a read past this
 * limit is unavailable, and the use that needed it is refused without latching.
 */
export const CHAIN_TIMEOUT_MS = 5_000;

/** The options of one command: its environment, and its time limit, which defaults to the listing limit. */
export type CommandOptions = { env?: NodeJS.ProcessEnv; timeoutMs?: number };

/** Runs one command without a shell and returns its standard output, or undefined when it fails. */
export type CommandRunner = (
  command: string,
  args: readonly string[],
  options?: CommandOptions
) => Promise<string | undefined>;

/** The facts a platform reader reads from: the platform, the `/proc` port, the command runner and the level limit. */
export type ChainDeps = {
  platform: NodeJS.Platform;
  proc: ProcPort;
  runner: CommandRunner;
  levels: number;
};

/** The chain of one MCP pid. Tests and the MCP origin inject a fake one. */
export type ChainPort = (pid: number) => Promise<ChainReading>;

/** The ordering rule of a platform. Windows orders starts; Linux and macOS are reparented. */
export function orderingOf(platform: NodeJS.Platform): Ordering {
  if (platform === "win32") return "start_strict";
  return "reparented";
}

/** The chain of this machine, read with the default platform facts. */
export const OS_CLIENT_CHAIN: ChainPort = (pid) =>
  readClientChainOs(pid, defaultDeps());

export function defaultDeps(): ChainDeps {
  return {
    platform: process.platform,
    proc: NODE_PROC_PORT,
    runner: runCommand,
    levels: ANCESTOR_LEVELS
  };
}

/**
 * The chain from a pid upward, with at most `levels` parents. Each link carries its kind and start instant, and no
 * command line leaves the reader. A platform without a reader has no chain.
 */
export function readClientChainOs(
  pid: number,
  deps: ChainDeps = defaultDeps()
): Promise<ChainReading> {
  const reader = READERS[deps.platform] ?? UNSUPPORTED;
  return reader(pid, deps);
}

type PlatformReader = (pid: number, deps: ChainDeps) => Promise<ChainReading>;

const UNSUPPORTED: PlatformReader = async () =>
  unavailable("platform_unsupported");

const READERS: Partial<Record<NodeJS.Platform, PlatformReader>> = {
  win32: readWindowsChain,
  linux: readLinuxChain,
  darwin: readDarwinChain
};

// Windows: one PowerShell command walks the process table in memory. Its output carries pid, ppid, start, kind and
// the end of the walk. The command line is read and classified inside the script and is never printed.
async function readWindowsChain(
  pid: number,
  deps: ChainDeps
): Promise<ChainReading> {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return unavailable("invalid_pid");
  }
  const output = await deps.runner(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      encodedScriptOf(pid, deps.levels)
    ],
    { timeoutMs: CHAIN_TIMEOUT_MS }
  );
  if (output === undefined) return unavailable("command_failed");
  return parseWindowsChain(output);
}

// Linux: /proc only. Each link is read from its own files; the start is the boot id and the clock ticks.
async function readLinuxChain(
  pid: number,
  deps: ChainDeps
): Promise<ChainReading> {
  const boot = await bootIdOf(deps.proc);
  if (boot === undefined) return unavailable("boot_id_unreadable");
  return walkPosix(pid, deps.levels, (current) =>
    linuxLink(deps.proc, boot, current)
  );
}

async function linuxLink(
  proc: ProcPort,
  boot: string,
  pid: number
): Promise<ChainLink | undefined> {
  const text = await proc.readText(`/proc/${pid}/stat`);
  const stat = text === undefined ? undefined : parseProcStat(text);
  if (stat === undefined) return undefined;
  const image = imageOfComm(stat.comm);
  const executable = await linuxExecutable(proc, pid);
  const script = await linuxScript(proc, pid, image, executable);
  return {
    pid,
    ppid: stat.ppid,
    start: { kind: "token", token: `${boot}:${stat.starttime}` },
    kind: clientKindOf({ image, executable, script })
  };
}

async function linuxExecutable(
  proc: ProcPort,
  pid: number
): Promise<ExecutableFact> {
  const target = await proc.readLink(`/proc/${pid}/exe`);
  if (target === undefined) return { status: "unreadable" };
  return { status: "read", path: target };
}

async function linuxScript(
  proc: ProcPort,
  pid: number,
  image: string,
  executable: ExecutableFact
): Promise<ScriptFact> {
  if (!isScriptHostOf(image, executable)) return { status: "read", paths: [] };
  const text = await proc.readText(`/proc/${pid}/cmdline`);
  if (text === undefined) return { status: "unreadable" };
  return scriptsOfArguments(parseCmdline(text).slice(1));
}

// macOS: one `ps` table, then the script of each node or bun link. Not proven on a real Mac.
async function readDarwinChain(
  pid: number,
  deps: ChainDeps
): Promise<ChainReading> {
  const output = await deps.runner(
    "ps",
    ["-A", "-o", "pid=", "-o", "ppid=", "-o", "lstart=", "-o", "comm="],
    { env: { ...process.env, LC_ALL: "C" }, timeoutMs: CHAIN_TIMEOUT_MS }
  );
  if (output === undefined) return unavailable("command_failed");
  const table = darwinTableOf(output);
  return walkPosix(pid, deps.levels, (current) =>
    darwinLink(deps, table, current)
  );
}

type DarwinRow = { ppid: number; lstart: string; comm: string };

/** Parses `ps -o pid= -o ppid= -o lstart= -o comm=`; the start text keeps its single spaces. */
export function darwinTableOf(output: string): Map<number, DarwinRow> {
  const rows = output.split(/\r?\n/).map(darwinRowOf);
  return new Map(
    rows.filter((row): row is [number, DarwinRow] => row !== undefined)
  );
}

function darwinRowOf(line: string): [number, DarwinRow] | undefined {
  const match =
    /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4})\s+(.+?)\s*$/.exec(
      line
    );
  if (match === null) return undefined;
  const [, pid, ppid, lstart, comm] = match;
  return [
    Number(pid),
    { ppid: Number(ppid), lstart: lstart.replace(/\s+/g, " "), comm }
  ];
}

async function darwinLink(
  deps: ChainDeps,
  table: Map<number, DarwinRow>,
  pid: number
): Promise<ChainLink | undefined> {
  const row = table.get(pid);
  if (row === undefined) return undefined;
  const image = imageOfComm(row.comm.split("/").pop() ?? "");
  const executable: ExecutableFact = row.comm.startsWith("/")
    ? { status: "read", path: row.comm }
    : { status: "unreadable" };
  const script = await darwinScript(deps, pid, image, executable);
  return {
    pid,
    ppid: row.ppid,
    start: { kind: "token", token: row.lstart },
    kind: clientKindOf({ image, executable, script })
  };
}

async function darwinScript(
  deps: ChainDeps,
  pid: number,
  image: string,
  executable: ExecutableFact
): Promise<ScriptFact> {
  if (!isScriptHostOf(image, executable)) return { status: "read", paths: [] };
  const args = await deps.runner("ps", ["-p", String(pid), "-o", "args="], {
    env: { ...process.env, LC_ALL: "C" },
    timeoutMs: CHAIN_TIMEOUT_MS
  });
  if (args === undefined) return { status: "unreadable" };
  return scriptsOfArguments(splitCommandLine(args).slice(1));
}

/**
 * The walk shared by the POSIX readers: from the MCP pid up, one link at a time. A missing parent is unreadable, not
 * gone, because a live process can be reparented between two reads; only ppid 0 is a root.
 */
async function walkPosix(
  pid: number,
  levels: number,
  linkOf: (pid: number) => Promise<ChainLink | undefined>
): Promise<ChainReading> {
  const first = await linkOf(pid);
  if (first === undefined) return unavailable("mcp_unreadable");
  return extendPosix(levels, linkOf, [first]);
}

async function extendPosix(
  levels: number,
  linkOf: (pid: number) => Promise<ChainLink | undefined>,
  links: ChainLink[]
): Promise<ChainReading> {
  const last = links[links.length - 1];
  if (last.ppid === 0) return { status: "available", links, end: "root" };
  if (links.length > levels)
    return { status: "available", links, end: "limit" };
  const parent = await linkOf(last.ppid);
  if (parent === undefined)
    return { status: "available", links, end: "unreadable" };
  return extendPosix(levels, linkOf, [...links, parent]);
}

function unavailable(reason: string): ChainReading {
  return { status: "unavailable", reason };
}

/** Runs one command with no shell, and returns its output only. A failure is undefined and its error never leaves. */
export function runCommand(
  command: string,
  args: readonly string[],
  options: CommandOptions = {}
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      {
        shell: false,
        windowsHide: true,
        timeout: options.timeoutMs ?? PROCESS_TABLE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: options.env
      },
      (error, stdout) => resolve(error ? undefined : stdout)
    );
  });
}
