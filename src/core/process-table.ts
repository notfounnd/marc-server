import { isTuiOf, remoteOf, resumeSessionIdOf } from "./codex-command-line.js";

/**
 * One row of the operating system's process table. The parent walk needs the two identifiers; the start
 * instant, in epoch milliseconds, is present only where the reader asked for it.
 */
export type ProcessRow = { pid: number; ppid: number; startedAt?: number };

/** The table as it was read: its rows, or the reason it could not be read. */
export type ProcessTableRead =
  | { status: "available"; rows: ProcessRow[] }
  | { status: "unavailable"; reason: string };

/** How many parents the waiter's identity check climbs. */
export const ANCESTOR_LEVELS = 8;

/**
 * Parses `pid ppid` lines. One malformed line makes the whole table unreadable: a partial table cannot
 * prove that an ancestor is missing, so it cannot prove an absence either.
 */
export function parseProcessRows(output: string): ProcessTableRead {
  return parseRows(output, rowOfLine);
}

/**
 * Parses `pid ppid startedAt` lines, where startedAt is epoch milliseconds, and also `pid ppid` lines.
 * A row without its start still proves its pid and parent, so it never turns the table unreadable. The
 * same malformed-line rule as parseProcessRows applies to everything else.
 */
export function parseStartedProcessRows(output: string): ProcessTableRead {
  return parseRows(output, startedRowOfLine);
}

/**
 * The parents of a pid, nearest first, up to `levels`. A missing link, a non-positive parent or a repeated
 * parent ends the chain, so a cycle in a damaged table cannot loop.
 */
export function ancestorsOf(
  rows: readonly ProcessRow[],
  pid: number,
  levels: number = ANCESTOR_LEVELS
): number[] {
  const parents = new Map(rows.map((row) => [row.pid, row.ppid]));
  return climb(parents, pid, levels, []);
}

export function hasPid(rows: readonly ProcessRow[], pid: number): boolean {
  return rows.some((row) => row.pid === pid);
}

/**
 * The leaves of the chains that some processes of one session form in the table. A process that is an ancestor, within
 * the table's depth, of another process of the same set is dropped, and the leaves remain. A launcher chain of executables
 * that share the same resume is therefore one interactive process, and two leaves are two independent chains. The
 * executable's path plays no part, because shims share its name.
 */
export function chainLeavesOf<Fact extends ProcessIdentity>(
  facts: readonly Fact[],
  rows: readonly ProcessRow[]
): Fact[] {
  return facts.filter(
    (fact) =>
      !facts.some(
        (other) =>
          other !== fact && ancestorsOf(rows, other.pid).includes(fact.pid)
      )
  );
}

function climb(
  parents: ReadonlyMap<number, number>,
  pid: number,
  levels: number,
  chain: number[]
): number[] {
  const parent = parents.get(pid);
  if (levels === 0 || parent === undefined) return chain;
  if (parent <= 0 || chain.includes(parent)) return chain;
  return climb(parents, parent, levels - 1, [...chain, parent]);
}

function parseRows(
  output: string,
  rowOf: (line: string) => ProcessRow | undefined
): ProcessTableRead {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return unavailable("empty_output");
  const rows = lines.map(rowOf);
  if (rows.some((row) => row === undefined)) {
    return unavailable("invalid_output");
  }
  return { status: "available", rows: rows as ProcessRow[] };
}

function rowOfLine(line: string): ProcessRow | undefined {
  const parts = line.split(/\s+/);
  if (parts.length !== 2) return undefined;
  return rowOfPair(parts);
}

function startedRowOfLine(line: string): ProcessRow | undefined {
  const parts = line.split(/\s+/);
  if (parts.length === 2) return rowOfPair(parts);
  if (parts.length !== 3) return undefined;
  const row = rowOfPair(parts.slice(0, 2));
  const startedAt = Number(parts[2]);
  if (row === undefined || !Number.isInteger(startedAt)) return undefined;
  return { ...row, startedAt };
}

function rowOfPair(parts: string[]): ProcessRow | undefined {
  const pid = Number(parts[0]);
  const ppid = Number(parts[1]);
  if (!Number.isInteger(pid) || !Number.isInteger(ppid)) return undefined;
  return { pid, ppid };
}

function unavailable(reason: string): ProcessTableRead {
  return { status: "unavailable", reason };
}

/** A row that also names the executable the process runs, when the reader could learn it. */
export type ExecutableRow = ProcessRow & { executablePath?: string };

/** The executable table as it was read: its rows, or the reason it could not be read. */
export type ExecutableTableRead =
  | { status: "available"; rows: ExecutableRow[] }
  | { status: "unavailable"; reason: string };

/**
 * Parses `pid<TAB>ppid<TAB>startedAt<TAB>executablePath` lines. The start and the path may be empty. Tabs are
 * the separator because executable paths contain spaces. A malformed line makes the table unreadable.
 */
export function parseExecutableRows(output: string): ExecutableTableRead {
  // Only the line break goes: a trailing tab is the empty path column, and trimming would drop it.
  const lines = output.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return unavailable("empty_output");
  const rows = lines.map(executableRowOfLine);
  if (rows.some((row) => row === undefined)) {
    return unavailable("invalid_output");
  }
  return { status: "available", rows: rows as ExecutableRow[] };
}

/**
 * The descendants of a pid within `levels` parents, in table order. A descendant is a row whose parent chain
 * reaches the pid. The chain stops at a missing link or a repeated parent, so a damaged table cannot loop.
 */
export function descendantRowsOf<Row extends ProcessRow>(
  rows: readonly Row[],
  pid: number,
  levels: number = ANCESTOR_LEVELS
): Row[] {
  const parents = new Map(rows.map((row) => [row.pid, row.ppid]));
  return rows.filter((row) => {
    const chain = climb(parents, row.pid, levels, []);
    return chain.includes(pid);
  });
}

/**
 * The descendants of a pid that the table verifies: every link of the parent chain carries a known start instant, and
 * a child never starts before its parent. Windows reuses pids, so a row whose parent pid now names a process born
 * after it is a stale link, and it is left out, so it is never observed and never ended.
 */
export function verifiedDescendantRowsOf<Row extends ProcessRow>(
  rows: readonly Row[],
  pid: number,
  levels: number = ANCESTOR_LEVELS
): Row[] {
  const byPid = new Map(rows.map((row) => [row.pid, row] as const));
  return rows.filter((row) => verifiedUnder(row, byPid, pid, levels));
}

function verifiedUnder<Row extends ProcessRow>(
  row: Row,
  byPid: ReadonlyMap<number, Row>,
  pid: number,
  levels: number
): boolean {
  if (levels === 0 || row.startedAt === undefined) return false;
  const parent = byPid.get(row.ppid);
  if (parent === undefined || parent.startedAt === undefined) return false;
  if (row.startedAt < parent.startedAt) return false;
  if (parent.pid === pid) return true;
  return verifiedUnder(parent, byPid, pid, levels - 1);
}

function executableRowOfLine(line: string): ExecutableRow | undefined {
  const parts = line.split("\t");
  if (parts.length !== 4) return undefined;
  const row = rowOfPair(parts.slice(0, 2));
  if (row === undefined) return undefined;
  const startedAt = parts[2] === "" ? undefined : Number(parts[2]);
  if (startedAt !== undefined && !Number.isInteger(startedAt)) return undefined;
  const executablePath = parts[3] === "" ? undefined : parts[3];
  return { ...row, startedAt, executablePath };
}

/** A process identity: its pid and the instant it started, in epoch milliseconds. A reused pid has another instant. */
export type ProcessIdentity = { pid: number; startedAt: number };

/** A native Codex process that runs an interactive resume of one session, as the host's table shows it. */
export type CodexResumeFact = ProcessIdentity & {
  nativeSessionId: string;
  /** The value of the resume's `--remote` option, when it names a client URL. Absent when it names none. */
  remote?: string;
};

/**
 * A native Codex process of the host with a readable command line, resume or not. Its native id is named only by a
 * resume, and its remote only by a `--remote` option. A TUI opened by hand has neither, so only its pid and start prove it.
 * A native whose command word is neither absent nor `resume` (`exec`, `app-server`, its `proxy`) is marked `notTui`: it
 * is a host-side process and never a TUI, so the queue never reads it as one.
 */
export type CodexNativeFact = ProcessIdentity & {
  nativeSessionId?: string;
  remote?: string;
  notTui?: true;
};

/**
 * The Codex resumes of the host, and every native process with a readable command line and a start instant, or the
 * reason the command lines of its candidates could not be read. The natives are read in the same pass as the resumes.
 */
export type CodexProcessesRead =
  | {
      status: "available";
      resumes: CodexResumeFact[];
      natives?: CodexNativeFact[];
    }
  | { status: "unavailable"; reason: string };

const CODEX_IMAGE = "codex";
/**
 * Parses the Codex candidates of the host: `pid<TAB>startedAt<TAB>image<TAB>readable<TAB>commandLineBase64` lines, where
 * startedAt is epoch milliseconds or empty, and readable is 1 or 0. Only the native `codex` executable is a candidate,
 * because it carries its own `resume <UUID>`, and a launcher such as node never hides one. A native candidate whose
 * command line is unreadable makes the reading unavailable, because its resume could not be seen. An unreadable process of
 * any other image, such as a node of another user, does not change the reading. The command line is decoded here in
 * memory, and only the resume facts leave this function.
 */
export function parseCodexProcessRows(output: string): CodexProcessesRead {
  const lines = output.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const rows = lines.map(codexRowOfLine);
  if (rows.some((row) => row === undefined)) {
    return unavailableRead("invalid_output");
  }
  const natives = (rows as CodexRow[]).filter(isNative);
  if (natives.some((row) => !row.readable)) {
    return unavailableRead("command_line_unreadable");
  }
  return resumesOf(natives);
}

type CodexRow = {
  pid: number;
  startedAt: number | undefined;
  image: string;
  readable: boolean;
  commandLine: string;
};

function codexRowOfLine(line: string): CodexRow | undefined {
  const parts = line.split("\t");
  if (parts.length !== 5) return undefined;
  const pid = Number(parts[0]);
  if (!Number.isInteger(pid)) return undefined;
  const startedAt = parts[1] === "" ? undefined : Number(parts[1]);
  if (startedAt !== undefined && !Number.isInteger(startedAt)) return undefined;
  const readable = parts[3] === "1";
  const commandLine = readable ? decodedOf(parts[4]) : "";
  return { pid, startedAt, image: imageOf(parts[2]), readable, commandLine };
}

function decodedOf(encoded: string): string {
  return Buffer.from(encoded, "base64").toString("utf8");
}

function imageOf(name: string): string {
  return name.toLowerCase().replace(/\.exe$/, "");
}

function isNative(row: CodexRow): boolean {
  return row.image === CODEX_IMAGE;
}

function resumesOf(natives: CodexRow[]): CodexProcessesRead {
  const resumes: CodexResumeFact[] = [];
  const identities: CodexNativeFact[] = [];
  for (const row of natives) {
    const notTui = !isTuiOf(row.commandLine);
    const nativeSessionId = resumeSessionIdOf(row.commandLine);
    const remote = remoteOf(row.commandLine);
    if (row.startedAt !== undefined) {
      identities.push({
        pid: row.pid,
        startedAt: row.startedAt,
        ...(nativeSessionId === undefined ? {} : { nativeSessionId }),
        ...(remote === undefined ? {} : { remote }),
        ...(notTui ? { notTui: true as const } : {})
      });
    }
    if (nativeSessionId === undefined) continue;
    if (row.startedAt === undefined) {
      return unavailableRead("process_start_unreadable");
    }
    resumes.push({
      pid: row.pid,
      startedAt: row.startedAt,
      nativeSessionId,
      ...(remote === undefined ? {} : { remote })
    });
  }
  return { status: "available", resumes, natives: identities };
}

function unavailableRead(reason: string): CodexProcessesRead {
  return { status: "unavailable", reason };
}
