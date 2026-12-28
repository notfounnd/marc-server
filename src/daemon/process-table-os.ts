import { execFile } from "node:child_process";
import { readlink } from "node:fs/promises";
import { PROCESS_TABLE_TIMEOUT_MS } from "../core/client-chain-os.js";
import {
  codexRowsOfProc,
  NODE_PROC_PORT,
  readLinuxProcessRows
} from "../core/linux-proc.js";
import {
  parseCodexProcessRows,
  parseExecutableRows,
  parseStartedProcessRows,
  type CodexProcessesRead,
  type ExecutableRow,
  type ExecutableTableRead,
  type ProcessRow,
  type ProcessTableRead
} from "../core/process-table.js";

/** The source of the process table. Tests inject a fake one; production reads the operating system. */
export type ProcessTablePort = {
  list(): Promise<ProcessTableRead>;
  /**
   * The same table with each process's executable path, when the reader can learn it. The identity checks use
   * `list` only, so they do not change with this reader.
   */
  listExecutables?: () => Promise<ExecutableTableRead>;
};

type Reader = {
  command: string;
  args: readonly string[];
  /** Turns the command's output into `pid ppid [startedAt]` lines, when the command does not print them. */
  normalize?: (stdout: string) => string;
  /** A fixed locale for the command, so its date text parses the same on every machine. */
  env?: NodeJS.ProcessEnv;
};

/**
 * The read-only listing of Windows and macOS. The pid, the parent pid and the start instant are asked for, and no
 * command line is requested here. Nothing runs through a shell. The start instant is epoch milliseconds, read in the
 * same command as the table, so two readings of one reader compare. Linux reads `/proc` instead (see `listOf`), since
 * slim images have no `ps`. The one command line reader is `readCodexProcesses`, which keeps the text in memory and
 * returns only resume facts.
 */
const READERS: Record<"win32" | "darwin", Reader> = {
  win32: {
    command: "powershell.exe",
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ForEach-Object { $line = [string]$_.ProcessId + ' ' + [string]$_.ParentProcessId; if ($_.CreationDate) { $line += ' ' + ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; $line }"
    ]
  },
  darwin: {
    command: "ps",
    args: ["-A", "-o", "pid=", "-o", "ppid=", "-o", "lstart="],
    normalize: startRowsOfPosix,
    env: { ...process.env, LC_ALL: "C" }
  }
};

/** The table of this machine: the port the daemon uses unless a test injects another. */
export const OS_PROCESS_TABLE: ProcessTablePort = {
  list: () => listOf(process.platform),
  listExecutables: () => executablesOf(process.platform)
};

/** The rows of one platform: `/proc` on Linux, the platform command elsewhere. */
function listOf(platform: NodeJS.Platform): Promise<ProcessTableRead> {
  if (platform === "linux") return readLinuxProcessRows(NODE_PROC_PORT);
  return runReader(readerFor(platform));
}

/**
 * The table with executable paths. Windows reads them in the same listing, from the CIM class. Linux reads each
 * process's `/proc/<pid>/exe` link, and macOS reads the absolute command path of `ps`. Any other platform keeps
 * the rows and no paths, so no process can be matched by its executable there.
 */
export async function executablesOf(
  platform: NodeJS.Platform
): Promise<ExecutableTableRead> {
  if (platform === "win32") return runWindowsExecutables();
  const base = await listOf(platform);
  if (base.status !== "available") return base;
  const rows = await withExecutablePaths(base.rows, platform);
  return { status: "available", rows };
}

/** The CIM listing with the executable path as its last column, so a path with spaces stays whole. */
const WINDOWS_EXECUTABLES =
  "Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,CreationDate,ExecutablePath | ForEach-Object { $t = [char]9; $line = [string]$_.ProcessId + $t + [string]$_.ParentProcessId + $t; if ($_.CreationDate) { $line += ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; $line + $t + [string]$_.ExecutablePath }";

function runWindowsExecutables(): Promise<ExecutableTableRead> {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_EXECUTABLES],
      {
        shell: false,
        windowsHide: true,
        timeout: PROCESS_TABLE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024
      },
      (error, stdout) => {
        if (error) {
          resolve({ status: "unavailable", reason: "command_failed" });
          return;
        }
        resolve(parseExecutableRows(stdout));
      }
    );
  });
}

type PathReader = (rows: readonly ProcessRow[]) => Promise<Map<number, string>>;

const PATH_READERS: Readonly<Record<string, PathReader>> = {
  linux: linuxPathsOf,
  darwin: darwinPathsOf
};

async function withExecutablePaths(
  rows: readonly ProcessRow[],
  platform: string
): Promise<ExecutableRow[]> {
  const read = PATH_READERS[platform];
  const paths =
    read === undefined ? new Map<number, string>() : await read(rows);
  return rows.map((row) => ({ ...row, executablePath: paths.get(row.pid) }));
}

/** Each process's `/proc/<pid>/exe` link. A process whose link cannot be read has no path. */
async function linuxPathsOf(
  rows: readonly ProcessRow[]
): Promise<Map<number, string>> {
  const entries = await Promise.all(
    rows.map(async (row) => {
      try {
        const target = await readlink(`/proc/${row.pid}/exe`);
        return [row.pid, target] as const;
      } catch {
        return [row.pid, undefined] as const;
      }
    })
  );
  return new Map(
    entries.flatMap(([pid, target]) =>
      target === undefined ? [] : [[pid, target] as const]
    )
  );
}

/** The absolute command path of each process, as `ps -o comm=` prints it on macOS. A relative command is no path. */
async function darwinPathsOf(
  rows: readonly ProcessRow[]
): Promise<Map<number, string>> {
  const output = await new Promise<string>((resolve) => {
    execFile(
      "ps",
      ["-A", "-o", "pid=", "-o", "comm="],
      {
        shell: false,
        timeout: PROCESS_TABLE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, LC_ALL: "C" }
      },
      (error, stdout) => resolve(error ? "" : stdout)
    );
  });
  const known = new Set(rows.map((row) => row.pid));
  const paths = new Map<number, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\/.*?)\s*$/.exec(line);
    if (match === null) continue;
    const pid = Number(match[1]);
    if (known.has(pid)) paths.set(pid, match[2]);
  }
  return paths;
}

/** The executable table of a platform, for the Codex turn probe. */
export function executableTableOf(): Promise<ExecutableTableRead> {
  return executablesOf(process.platform);
}

/** The port a daemon reads from: the injected one, or the operating system's. */
export function processesOf(
  port: ProcessTablePort | undefined
): ProcessTablePort {
  if (port !== undefined) return port;
  return OS_PROCESS_TABLE;
}

/**
 * Converts `ps -o lstart=` lines, `pid ppid Day Mon dd hh:mm:ss yyyy`, into `pid ppid startedAt` lines. A
 * line whose start does not parse keeps its pid and parent only. A malformed line passes through unchanged,
 * so the parser rejects the whole table.
 */
export function startRowsOfPosix(stdout: string): string {
  return stdout.split(/\r?\n/).map(startRowOfPosixLine).join("\n");
}

function startRowOfPosixLine(line: string): string {
  const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
  if (!match) return line;
  const [, pid, ppid, started] = match;
  const startedAt = Date.parse(started.replace(/\s+/g, " "));
  if (Number.isNaN(startedAt)) return `${pid} ${ppid}`;
  return `${pid} ${ppid} ${startedAt}`;
}

function readerFor(platform: NodeJS.Platform): Reader {
  if (platform === "win32") return READERS.win32;
  return READERS.darwin;
}

function runReader(reader: Reader): Promise<ProcessTableRead> {
  return new Promise((resolve) => {
    execFile(
      reader.command,
      [...reader.args],
      {
        shell: false,
        windowsHide: true,
        timeout: PROCESS_TABLE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: reader.env
      },
      (error, stdout) => {
        if (error) {
          resolve({ status: "unavailable", reason: "command_failed" });
          return;
        }
        resolve(parseStartedProcessRows(normalizedOf(reader, stdout)));
      }
    );
  });
}

function normalizedOf(reader: Reader, stdout: string): string {
  if (reader.normalize === undefined) return stdout;
  return reader.normalize(stdout);
}

/**
 * The one command-line listing. Windows matches the native `codex.exe` in CIM and prints its pid, start, image, a
 * readability flag and its command line in base64. Launchers are not listed: the native process carries its own resume,
 * and an unreadable process of another image cannot hide one. The text is decoded in memory by the core parser, and only
 * the resume facts of the native processes leave it.
 */
const WINDOWS_CODEX_CANDIDATES =
  "Get-CimInstance -ClassName Win32_Process -Property ProcessId,Name,CreationDate,CommandLine | Where-Object { $_.Name -eq 'codex.exe' } | ForEach-Object { $t = [char]9; $start = ''; if ($_.CreationDate) { $start = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; $readable = '0'; $encoded = ''; if ($null -ne $_.CommandLine) { $readable = '1'; $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$_.CommandLine)) }; [string]$_.ProcessId + $t + [string]$start + $t + [string]$_.Name + $t + $readable + $t + $encoded }";

const CODEX_READERS: Record<"win32" | "darwin", Reader> = {
  win32: {
    command: "powershell.exe",
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      WINDOWS_CODEX_CANDIDATES
    ]
  },
  darwin: {
    command: "ps",
    args: ["-A", "-o", "pid=", "-o", "lstart=", "-o", "args="],
    normalize: codexRowsOfPosix,
    env: { ...process.env, LC_ALL: "C" }
  }
};

/**
 * The Codex candidates of this host, read in one command. Their command lines are matched in memory and are never
 * returned, stored or printed; only the resume facts of the native processes leave the reader. A failed listing is
 * unavailable, so a free slot is never judged free on a missing reading. Linux reads `/proc`, so it needs no `ps`.
 */
export function readCodexProcesses(
  platform: NodeJS.Platform = process.platform
): Promise<CodexProcessesRead> {
  if (platform === "linux") return readCodexFromProc();
  return readCodexFromCommand(codexReaderOf(platform));
}

async function readCodexFromProc(): Promise<CodexProcessesRead> {
  const text = await codexRowsOfProc(NODE_PROC_PORT);
  if (text === undefined)
    return { status: "unavailable", reason: "proc_unreadable" };
  return parseCodexProcessRows(text);
}

function readCodexFromCommand(reader: Reader): Promise<CodexProcessesRead> {
  return new Promise((resolve) => {
    execFile(
      reader.command,
      [...reader.args],
      {
        shell: false,
        windowsHide: true,
        timeout: PROCESS_TABLE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: reader.env
      },
      (error, stdout) => {
        if (error) {
          resolve({ status: "unavailable", reason: "command_failed" });
          return;
        }
        resolve(parseCodexProcessRows(normalizedOf(reader, stdout)));
      }
    );
  });
}

function codexReaderOf(platform: NodeJS.Platform): Reader {
  if (platform === "win32") return CODEX_READERS.win32;
  return CODEX_READERS.darwin;
}

/**
 * Turns `ps -o pid= -o lstart= -o args=` lines into the candidate rows the core parser reads: pid, start, image,
 * readability and the command line in base64. A line that does not match passes through, so the parser rejects it and
 * the whole reading is unavailable.
 */
export function codexRowsOfPosix(stdout: string): string {
  return stdout
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map(codexRowOfPosixLine)
    .join("\n");
}

function codexRowOfPosixLine(line: string): string {
  const match =
    /^\s*(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4})\s*(.*)$/.exec(
      line
    );
  if (!match) return line;
  const [, pid, lstart, args] = match;
  const startedAt = Date.parse(lstart.replace(/\s+/g, " "));
  const start = Number.isNaN(startedAt) ? "" : String(startedAt);
  const readable = args.length > 0;
  const encoded = readable ? Buffer.from(args, "utf8").toString("base64") : "";
  return [pid, start, imageOfArgs(args), readable ? "1" : "0", encoded].join(
    "\t"
  );
}

function imageOfArgs(args: string): string {
  const executable = args.trim().split(/\s+/)[0] ?? "";
  return executable.split("/").pop() ?? "";
}
