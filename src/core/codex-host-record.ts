/**
 * The record the daemon keeps for a workspace's Codex host. It holds the last generation the host had and, while a
 * host runs, the identity of its process: the pid with its start instant. A pid that the operating system reused
 * never matches, so the record can find a host that a dead daemon left behind without stopping anything else.
 * Parsing and the orphan decision are pure. The file itself is read and written elsewhere.
 */
import type { ProcessRow, ProcessTableRead } from "./process-table.js";

/** The record format. A file with another version is unreadable, and is never acted on. */
export const HOST_RECORD_VERSION = 1;

/**
 * A thread the daemon opened on the host. It keeps both ids: the mARC thread names the slot that owns it, and the
 * native id is the Codex thread the host knows, which is what the protocol uses.
 */
export type HostSession = { threadId: string; nativeSessionId: string };

export type HostRecord = {
  version: typeof HOST_RECORD_VERSION;
  workspaceKey: string;
  /** The generation of the last host of this workspace. A new host takes the next one. */
  generation: number;
  /** The process of the live host, or absent when none is recorded as running. */
  host?: { pid: number; startedAt: number };
  /** The stable endpoint of the host, the same in every generation. */
  endpoint: string;
  /** The threads opened on the host. A new host of the workspace reopens them, and only them. */
  sessions?: HostSession[];
};

/** Reads a record from parsed JSON. Anything that does not match the format is unreadable, not a partial record. */
export function parseHostRecord(value: unknown): HostRecord | undefined {
  if (!isRecord(value)) return undefined;
  if (value.version !== HOST_RECORD_VERSION) return undefined;
  if (typeof value.workspaceKey !== "string") return undefined;
  if (typeof value.endpoint !== "string") return undefined;
  if (!isCount(value.generation)) return undefined;
  const host = parseHostIdentity(value.host);
  if (host === "invalid") return undefined;
  const sessions = parseSessions(value.sessions);
  if (sessions === "invalid") return undefined;
  return buildRecord(
    value.workspaceKey,
    value.generation,
    value.endpoint,
    host,
    sessions
  );
}

/** The record as the file holds it: stable key order, and a trailing newline. */
export function serializeHostRecord(record: HostRecord): string {
  return `${JSON.stringify(record, null, 2)}\n`;
}

/** What to do with a recorded host, given the process table. Only a proven identity is ever stopped. */
export type OrphanDecision =
  | { status: "none" }
  | { status: "stale" }
  | { status: "stop"; pid: number }
  | { status: "unknown"; reason: string };

/**
 * The decision for the host a record names. A record without a host has nothing to do. A table that cannot be read
 * proves nothing, so nothing is stopped. A pid with another start instant was reused, so the record is stale.
 */
export function orphanDecision(
  record: HostRecord,
  table: ProcessTableRead
): OrphanDecision {
  const host = record.host;
  if (host === undefined) return { status: "none" };
  if (table.status === "unavailable") {
    return { status: "unknown", reason: table.reason };
  }
  return matchOf(findRow(table.rows, host.pid), host);
}

/** True when a process row is the recorded host: the same pid and the same start instant. */
export function isRecordedHost(
  row: ProcessRow | undefined,
  host: { pid: number; startedAt: number }
): boolean {
  return row?.startedAt === host.startedAt;
}

function matchOf(
  row: ProcessRow | undefined,
  host: { pid: number; startedAt: number }
): OrphanDecision {
  if (row === undefined) return { status: "stale" };
  if (row.startedAt === undefined) {
    return { status: "unknown", reason: "start_unknown" };
  }
  if (!isRecordedHost(row, host)) return { status: "stale" };
  return { status: "stop", pid: host.pid };
}

function findRow(
  rows: readonly ProcessRow[],
  pid: number
): ProcessRow | undefined {
  return rows.find((row) => row.pid === pid);
}

function parseHostIdentity(
  value: unknown
): { pid: number; startedAt: number } | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return "invalid";
  if (!isPid(value.pid)) return "invalid";
  if (!isCount(value.startedAt)) return "invalid";
  return { pid: value.pid, startedAt: value.startedAt };
}

function parseSessions(value: unknown): HostSession[] | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return "invalid";
  return value.filter(isHostSession);
}

/** A session is kept only with both ids. An entry of the older format, or one missing an id, is dropped, not reopened. */
function isHostSession(value: unknown): value is HostSession {
  if (!isRecord(value)) return false;
  return isText(value.threadId) && isText(value.nativeSessionId);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function buildRecord(
  workspaceKey: string,
  generation: number,
  endpoint: string,
  host: { pid: number; startedAt: number } | undefined,
  sessions: HostSession[] | undefined
): HostRecord {
  const base = {
    version: HOST_RECORD_VERSION,
    workspaceKey,
    generation,
    endpoint,
    ...(sessions === undefined ? {} : { sessions })
  } as const;
  if (host === undefined) return base;
  return { ...base, host };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPid(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 1;
}
