/**
 * The state of one workspace's host as the registry keeps it, the answers it gives, and the small operations that read
 * or write that state: the phase transitions, the identity of a spawned host, and its record. The registry decides
 * when these run.
 */
import type { ChildProcess } from "node:child_process";
import type { HostRecord, HostSession } from "../core/codex-host-record.js";
import {
  nextPhase,
  type HostEvent,
  type HostPhase
} from "../core/codex-host-policy.js";
import type { ProcessTablePort } from "./process-table-os.js";
import type { CodexHostLaunch } from "./codex-host-process.js";
import type { CodexNative } from "./codex-host-launch.js";
import type { ExecutableSignature } from "./codex-host-replacement.js";
import { recordFileOf } from "./codex-host-endpoint.js";
import { writeHostRecord } from "./codex-host-record-file.js";

export type HostReady = {
  status: "ready";
  workspaceKey: string;
  generation: number;
  endpoint: string;
  /** The native the host started from, when the daemon resolved it for this host. */
  native?: CodexNative;
};

export type HostRefused = { status: "refused"; reason: string };

export type HostAnswer = HostReady | HostRefused;

/** What the registry tells the controller about a host that is up, before the host counts as ready. */
export type HostStartInfo = {
  root: string;
  workspaceKey: string;
  endpoint: string;
  generation: number;
  launch: CodexHostLaunch;
  /** The threads the host was asked to keep open, from the record of the previous generation. */
  sessions: readonly HostSession[];
};

/** The controller's answer: a host with sessions counts as ready only once its threads are reopened. */
export type ReadyAnswer = { status: "ready" } | HostRefused;

export type HostEntry = {
  root: string;
  key: string;
  endpoint: string;
  phase: HostPhase;
  generation: number;
  child?: ChildProcess;
  identity?: Identity;
  /** The threads opened on this host, kept in the record so a new generation reopens them. */
  sessions: HostSession[];
  idleSince?: number;
  starting?: Promise<HostAnswer>;
  stopping?: Promise<void>;
  /** A record write that a crash started. The next start waits for it, so it reads the record it wrote. */
  recording?: Promise<void>;
  /** The executable the host started with, read at its start. A ready host compares it on each use. */
  executable?: ExecutableSignature;
  /** The native of the start that made this host, so a ready answer carries the same location the host runs from. */
  native?: CodexNative;
  /**
   * A replacement check in progress. Every use of a ready host waits for it, so no use returns early during the
   * decision. It settles to a refusal only when the replacement failed after the old host stopped.
   */
  replacing?: Promise<HostAnswer | undefined>;
};

/** The process identity of a host: its pid and the instant it started. */
export type Identity = { pid: number; startedAt: number };

/** Moves the entry through an event. An event the phase does not accept leaves it where it is. */
export function applyEvent(entry: HostEntry, event: HostEvent): void {
  const next = nextPhase(entry.phase, event);
  if (next.status === "refused") return;
  entry.phase = next.phase;
}

export function readyOf(entry: HostEntry): HostReady {
  return {
    status: "ready",
    workspaceKey: entry.key,
    generation: entry.generation,
    endpoint: entry.endpoint,
    ...(entry.native === undefined ? {} : { native: entry.native })
  };
}

/**
 * Records a start that did not reach ready. The entry keeps the generation the start tried and its exit is written, so
 * the record names the generation that the next start takes a number above.
 */
export function refusalOf(
  dataDir: string
): (
  entry: HostEntry,
  generation: number,
  reason: string
) => Promise<HostRefused> {
  return async (entry, generation, reason) => {
    entry.generation = generation;
    applyEvent(entry, "exited");
    await writeEntryRecord(dataDir, entry, generation, undefined);
    return { status: "refused", reason };
  };
}

export function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

/** The identity of a spawned child, read from the table. Without a readable start instant there is no identity. */
export async function identityOf(
  table: ProcessTablePort,
  child: ChildProcess
): Promise<Identity | undefined> {
  const pid = child.pid;
  if (pid === undefined) return undefined;
  const read = await table.list();
  if (read.status === "unavailable") return undefined;
  const row = read.rows.find((candidate) => candidate.pid === pid);
  if (row === undefined) return undefined;
  if (row.startedAt === undefined) return undefined;
  return { pid, startedAt: row.startedAt };
}

/** Writes the entry's record: its generation, its host when one is running, and its sessions. */
export async function writeEntryRecord(
  dataDir: string,
  entry: HostEntry,
  generation: number,
  identity: Identity | undefined
): Promise<void> {
  const record: HostRecord = {
    version: 1,
    workspaceKey: entry.key,
    generation,
    endpoint: entry.endpoint,
    ...(entry.sessions.length === 0 ? {} : { sessions: [...entry.sessions] }),
    ...(identity === undefined ? {} : { host: identity })
  };
  await writeHostRecord(recordFileOf(dataDir, entry.key), record);
}

/** The sessions of a host keyed by their native id, the id the protocol and the subscriptions use. */
export function sessionMapOf(
  sessions: readonly HostSession[]
): Map<string, HostSession> {
  return new Map(
    sessions.map((session) => [session.nativeSessionId, session] as const)
  );
}

/**
 * Keeps or forgets one session of a host entry, told apart by the native id. False when nothing changes, so the
 * record is not written again.
 */
export function setSession(
  entry: HostEntry,
  session: HostSession,
  keep: boolean
): boolean {
  const sameNative = (known: HostSession): boolean =>
    known.nativeSessionId === session.nativeSessionId;
  if (entry.sessions.some(sameNative) === keep) return false;
  const rest = entry.sessions.filter((known) => !sameNative(known));
  entry.sessions = keep ? [...rest, session] : rest;
  return true;
}
