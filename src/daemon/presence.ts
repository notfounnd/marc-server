import { execFile } from "node:child_process";
import os from "node:os";
import type { ClientName } from "../core/client-identity.js";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../core/process-table.js";
import type {
  AgentsSource,
  ClientProcess,
  McpLeaseSource
} from "../core/session-slots.js";
import { workspaceWriteLockActive } from "../core/write-coordination.js";
import type { DaemonLease } from "../core/types.js";
import { delegatedLockKeyOf } from "./listener-file.js";
import { resolveCodexIdentity } from "./presence-codex.js";
import {
  OS_PROCESS_TABLE,
  readCodexProcesses as readOsCodexProcesses
} from "./process-table-os.js";

export const AGENTS_TIMEOUT_MS = 5_000;
export const AGENTS_CACHE_MS = 2_000;
/** The host table is read at most this often, so a view with many Codex slots reads it once. */
export const HOST_TABLE_CACHE_MS = 2_000;
export const LISTENING_STALE_MS = 30_000;

export type AgentsRunner = () => Promise<string>;

export type PresenceDependencies = {
  hostId: string;
  now: () => number;
  runAgents: AgentsRunner;
  /** Reads the process table of this host, for the start instants of Codex hosts. */
  readProcesses: () => Promise<ProcessTableRead>;
  /** Reads the Codex resume processes of this host, from their command lines in memory. Tests inject a fake. */
  readCodexProcesses: () => Promise<CodexProcessesRead>;
  lockActive: (
    marcPath: string,
    resource: string,
    staleAfterMs: number
  ) => Promise<boolean>;
};

/**
 * Identity sent by the MCP process. The ppid is the client process: the Claude Code process, or the Codex
 * host. Absent client is the legacy Claude Code format.
 */
export type ObservedIdentity = {
  client?: ClientName;
  nativeSessionId: string;
  pid: number;
  ppid: number;
  hostId: string;
};

export type ResolvedIdentity = {
  client: ClientName;
  nativeSessionId: string;
  envSessionId?: string;
  clientPid: number;
  clientStartedAt?: number;
  hostId: string;
};

export type SessionPresence = {
  hostId: string;
  now(): number;
  agents(): Promise<AgentsSource>;
  /** The host table, read at most once per HOST_TABLE_CACHE_MS. Only Codex slots need it. */
  hostTable(): Promise<ProcessTableRead>;
  /**
   * The Codex resume processes, read at most once per HOST_TABLE_CACHE_MS. The view reads it only for a Codex slot that
   * would otherwise be free, so a busy or listening slot never pays for the command-line listing.
   */
  codexProcesses(): Promise<CodexProcessesRead>;
  listening(
    marcPath: string,
    threadId: string,
    sessionId: string
  ): Promise<boolean>;
  /** A delegated waiter's lock, named from the stored wait hash. Its staleness is the same as listening's. */
  delegatedListening(
    marcPath: string,
    threadId: string,
    waitHash: string
  ): Promise<boolean>;
  mcpLeases(
    leases: Iterable<DaemonLease>,
    workspaceId: string
  ): McpLeaseSource[];
  resolveIdentity(identity: ObservedIdentity): Promise<ResolvedIdentity>;
};

type IdentifiedLease = DaemonLease & {
  nativeSessionId: string;
  pid: number;
  hostId: string;
};

type CachedAgents = { at: number; pending: Promise<AgentsSource> };
type CachedHosts = { at: number; pending: Promise<ProcessTableRead> };
type CachedCodex = { at: number; pending: Promise<CodexProcessesRead> };

export function createSessionPresence(
  overrides: Partial<PresenceDependencies> = {}
): SessionPresence {
  const deps: PresenceDependencies = {
    hostId: os.hostname(),
    now: () => Date.now(),
    runAgents: runClaudeAgents,
    readProcesses: () => OS_PROCESS_TABLE.list(),
    readCodexProcesses: () => readOsCodexProcesses(),
    lockActive: (marcPath, resource, staleAfterMs) =>
      workspaceWriteLockActive(marcPath, resource, { staleAfterMs }),
    ...overrides
  };
  let cache: CachedAgents | undefined;
  let hosts: CachedHosts | undefined;
  let codex: CachedCodex | undefined;

  function agents(): Promise<AgentsSource> {
    const at = deps.now();
    if (cache && at - cache.at < AGENTS_CACHE_MS) return cache.pending;
    const pending = readAgents(deps.runAgents);
    cache = { at, pending };
    return pending;
  }

  function hostTable(): Promise<ProcessTableRead> {
    const at = deps.now();
    if (hosts && at - hosts.at < HOST_TABLE_CACHE_MS) return hosts.pending;
    const pending = readHosts(deps.readProcesses);
    hosts = { at, pending };
    return pending;
  }

  function codexProcesses(): Promise<CodexProcessesRead> {
    const at = deps.now();
    if (codex && at - codex.at < HOST_TABLE_CACHE_MS) return codex.pending;
    const pending = readCodex(deps.readCodexProcesses);
    codex = { at, pending };
    return pending;
  }

  /** One resolver per client: the listing judges Claude Code, the host table judges Codex. */
  const resolvers: Record<
    ClientName,
    (identity: ObservedIdentity) => Promise<ResolvedIdentity>
  > = {
    "claude-code": async (identity) =>
      resolveIdentityFrom(await agents(), identity),
    codex: async (identity) => resolveCodexIdentity(await hostTable(), identity)
  };

  return {
    hostId: deps.hostId,
    now: () => deps.now(),
    agents,
    hostTable,
    codexProcesses,
    listening: (marcPath, threadId, sessionId) =>
      deps.lockActive(
        marcPath,
        `wait:${threadId}:${sessionId}`,
        LISTENING_STALE_MS
      ),
    delegatedListening: (marcPath, threadId, waitHash) =>
      deps.lockActive(
        marcPath,
        delegatedLockKeyOf(threadId, waitHash),
        LISTENING_STALE_MS
      ),
    mcpLeases: (leases, workspaceId) =>
      mcpLeaseSources(leases, workspaceId, deps.now()),
    resolveIdentity: (identity) =>
      resolvers[identity.client ?? "claude-code"](identity)
  };
}

async function readHosts(
  read: () => Promise<ProcessTableRead>
): Promise<ProcessTableRead> {
  try {
    return await read();
  } catch {
    return { status: "unavailable", reason: "command_failed" };
  }
}

/** A failed listing is unavailable, so a free Codex slot is never judged free on a missing reading. */
async function readCodex(
  read: () => Promise<CodexProcessesRead>
): Promise<CodexProcessesRead> {
  try {
    return await read();
  } catch {
    return { status: "unavailable", reason: "command_failed" };
  }
}

/** Runs `claude agents --json` without a shell; the only process spawned here. */
export function runClaudeAgents(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "claude",
      ["agents", "--json"],
      { shell: false, windowsHide: true, timeout: AGENTS_TIMEOUT_MS },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(stdout);
      }
    );
  });
}

async function readAgents(runner: AgentsRunner): Promise<AgentsSource> {
  try {
    return parseAgentsOutput(await runner());
  } catch {
    return { status: "unavailable", reason: "command_failed" };
  }
}

/**
 * An entry without a pid is not a live process and is skipped. An entry with a pid
 * that does not validate, or any entry that is not an object, makes the inventory
 * incomplete: absence cannot be proven from it, so the source is unavailable.
 */
export function parseAgentsOutput(output: string): AgentsSource {
  const parsed = parseJson(output);
  if (!Array.isArray(parsed)) {
    return { status: "unavailable", reason: "invalid_output" };
  }
  if (!parsed.every(isCompleteEntry)) {
    return { status: "unavailable", reason: "incomplete_inventory" };
  }
  return {
    status: "available",
    processes: parsed.filter(isClientRecord).map(toClientProcess)
  };
}

/**
 * The process at ppid is authoritative for the session ID and startedAt, so a
 * /clear inside Claude Code is seen. The environment ID is kept for diagnosis.
 */
export function resolveIdentityFrom(
  agents: AgentsSource,
  identity: ObservedIdentity
): ResolvedIdentity {
  const base: ResolvedIdentity = {
    client: "claude-code",
    nativeSessionId: identity.nativeSessionId,
    clientPid: identity.ppid,
    hostId: identity.hostId
  };
  const listed = listedProcess(agents, identity.ppid);
  if (!listed) return base;
  return {
    ...base,
    nativeSessionId: listed.sessionId,
    envSessionId:
      listed.sessionId === identity.nativeSessionId
        ? undefined
        : identity.nativeSessionId,
    clientStartedAt: listed.startedAt
  };
}

export function mcpLeaseSources(
  leases: Iterable<DaemonLease>,
  workspaceId: string,
  nowMs: number
): McpLeaseSource[] {
  return [...leases]
    .filter((lease): lease is IdentifiedLease =>
      isIdentifiedLease(lease, workspaceId, nowMs)
    )
    .map((lease) => ({
      nativeSessionId: lease.nativeSessionId,
      pid: lease.pid,
      hostId: lease.hostId
    }));
}

function listedProcess(
  agents: AgentsSource,
  pid: number
): ClientProcess | undefined {
  if (agents.status !== "available") return undefined;
  return agents.processes.find((process) => process.pid === pid);
}

function isIdentifiedLease(
  lease: DaemonLease,
  workspaceId: string,
  nowMs: number
): boolean {
  if (lease.workspaceId !== workspaceId) return false;
  if (lease.identifiedAt === undefined) return false;
  if (lease.nativeSessionId === undefined) return false;
  if (lease.pid === undefined || lease.hostId === undefined) return false;
  return Date.parse(lease.expiresAt) > nowMs;
}

function isCompleteEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!hasPid(value)) return true;
  return isClientRecord(value);
}

function hasPid(record: Record<string, unknown>): boolean {
  return record.pid !== undefined && record.pid !== null;
}

function isClientRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  return (
    Number.isInteger(value.pid) &&
    typeof value.startedAt === "number" &&
    typeof value.sessionId === "string"
  );
}

function toClientProcess(record: Record<string, unknown>): ClientProcess {
  return {
    pid: record.pid as number,
    startedAt: record.startedAt as number,
    sessionId: record.sessionId as string,
    status: typeof record.status === "string" ? record.status : ""
  };
}

function parseJson(output: string): unknown {
  try {
    return JSON.parse(output) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
