import { readdir, readFile, readlink } from "node:fs/promises";
import type { ProcessRow, ProcessTableRead } from "./process-table.js";

/** The file reads a Linux process reader needs. Tests inject a fake one; production reads /proc. */
export type ProcPort = {
  /** The text of a file, or undefined when it cannot be read. */
  readText(path: string): Promise<string | undefined>;
  /** The target of a symbolic link, or undefined when it cannot be read. */
  readLink(path: string): Promise<string | undefined>;
  /** The names in a directory, or undefined when it cannot be listed. */
  listDir(path: string): Promise<string[] | undefined>;
};

/** The facts of `/proc/<pid>/stat` the readers use. */
export type ProcStat = { ppid: number; comm: string; starttime: number };

/** The clock ticks per second of `/proc/<pid>/stat` start times. The /proc interface fixes it at 100 on Linux. */
export const CLOCK_TICKS_PER_SECOND = 100;

/** The production port: the real `/proc` of this machine. */
export const NODE_PROC_PORT: ProcPort = {
  readText: (path) =>
    readFile(path, "utf8").then(
      (text) => text,
      () => undefined
    ),
  readLink: (path) =>
    readlink(path).then(
      (target) => target,
      () => undefined
    ),
  listDir: (path) =>
    readdir(path).then(
      (names) => names,
      () => undefined
    )
};

/**
 * Parses `/proc/<pid>/stat`. The command name may hold spaces and parentheses, so it ends at the last `)`; the fields
 * after it start at field 3 (the state), which puts the parent pid at index 1 and the start time at index 19.
 */
export function parseProcStat(text: string): ProcStat | undefined {
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  if (open === -1 || close < open) return undefined;
  const fields = text
    .slice(close + 1)
    .trim()
    .split(/\s+/);
  const ppid = Number(fields[1]);
  const starttime = Number(fields[19]);
  if (!Number.isSafeInteger(ppid) || !Number.isSafeInteger(starttime)) {
    return undefined;
  }
  return { ppid, comm: text.slice(open + 1, close), starttime };
}

/** The arguments of `/proc/<pid>/cmdline`, which are NUL-separated. The empty text of a zombie has none. */
export function parseCmdline(text: string): string[] {
  const parts = text.split("\0");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/** The process name of `/proc/<pid>/stat`, in lower case, as the image the classifier reads. */
export function imageOfComm(comm: string): string {
  return comm
    .trim()
    .toLowerCase()
    .replace(/\.exe$/, "");
}

/** The boot id of this kernel: it changes at each boot, so a start token with it is unique to a boot. */
export async function bootIdOf(port: ProcPort): Promise<string | undefined> {
  const text = await port.readText("/proc/sys/kernel/random/boot_id");
  const id = text?.trim();
  if (id === undefined || id === "") return undefined;
  return id;
}

/** The boot time in whole seconds, from the `btime` line of `/proc/stat`, or undefined when it has none. */
export function bootTimeSecondsOf(procStat: string): number | undefined {
  const line = procStat.split("\n").find((text) => text.startsWith("btime "));
  if (line === undefined) return undefined;
  const seconds = Number(line.slice("btime ".length).trim());
  if (!Number.isSafeInteger(seconds)) return undefined;
  return seconds;
}

/** The numeric directories of `/proc`, which are the pids. */
export function pidsOf(names: readonly string[]): number[] {
  return names.filter((name) => /^\d+$/.test(name)).map((name) => Number(name));
}

/**
 * The process table of this machine from `/proc`: one row per pid with its parent and its start instant in epoch
 * milliseconds. The start is the boot time plus the ticks, so it keeps the same meaning as the other platforms'
 * rows. A process that disappears during the listing has no row.
 */
export async function readLinuxProcessRows(
  port: ProcPort
): Promise<ProcessTableRead> {
  const names = await port.listDir("/proc");
  const stat = await port.readText("/proc/stat");
  const btime = stat === undefined ? undefined : bootTimeSecondsOf(stat);
  if (names === undefined || btime === undefined) {
    return { status: "unavailable", reason: "proc_unreadable" };
  }
  const rows = await Promise.all(
    pidsOf(names).map((pid) => rowOf(port, pid, btime))
  );
  return {
    status: "available",
    rows: rows.filter((row): row is ProcessRow => row !== undefined)
  };
}

async function rowOf(
  port: ProcPort,
  pid: number,
  btime: number
): Promise<ProcessRow | undefined> {
  const stat = await statOf(port, pid);
  if (stat === undefined) return undefined;
  return { pid, ppid: stat.ppid, startedAt: startOf(stat, btime) };
}

async function statOf(
  port: ProcPort,
  pid: number
): Promise<ProcStat | undefined> {
  const text = await port.readText(`/proc/${pid}/stat`);
  return text === undefined ? undefined : parseProcStat(text);
}

/** The start instant of a process in epoch milliseconds: the boot time plus its start ticks. */
function startOf(stat: ProcStat, btime: number): number {
  return btime * 1000 + (stat.starttime * 1000) / CLOCK_TICKS_PER_SECOND;
}

/**
 * The Codex candidate rows of `/proc`, in the tab-separated form the core parser reads: pid, start in epoch
 * milliseconds, image (the basename of the first argument), readability and the arguments in base64. The arguments are
 * joined with spaces, as `ps` printed them before. A process whose arguments cannot be read is listed unreadable with
 * no image. Undefined when `/proc` itself cannot be read.
 */
export async function codexRowsOfProc(
  port: ProcPort
): Promise<string | undefined> {
  const names = await port.listDir("/proc");
  const stat = await port.readText("/proc/stat");
  const btime = stat === undefined ? undefined : bootTimeSecondsOf(stat);
  if (names === undefined || btime === undefined) return undefined;
  const lines = await Promise.all(
    pidsOf(names).map((pid) => codexRowOf(port, pid, btime))
  );
  return lines.filter((line): line is string => line !== undefined).join("\n");
}

async function codexRowOf(
  port: ProcPort,
  pid: number,
  btime: number
): Promise<string | undefined> {
  const stat = await statOf(port, pid);
  if (stat === undefined) return undefined;
  const cmdline = await port.readText(`/proc/${pid}/cmdline`);
  const args = cmdline === undefined ? [] : parseCmdline(cmdline);
  const readable = args.length > 0;
  const encoded = readable
    ? Buffer.from(args.join(" "), "utf8").toString("base64")
    : "";
  const image = readable ? basenameOf(args[0]) : "";
  return [
    pid,
    String(startOf(stat, btime)),
    image,
    readable ? "1" : "0",
    encoded
  ].join("\t");
}

function basenameOf(path: string): string {
  return path.split("/").pop() ?? "";
}
