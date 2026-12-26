import http from "node:http";
import {
  IDENTIFIED_LEASE_TTL_MS,
  isClientName,
  type ClientName
} from "../core/client-identity.js";
import type { DaemonConfig, DaemonLease } from "../core/types.js";
import { json, readBody } from "./http.js";
import type { UiEventBus } from "./events.js";

/** The heartbeat body an MCP process sends. Every field is validated before it is used. */
export type LeasePayload = {
  agentId?: unknown;
  workspaceId?: unknown;
  clientType?: unknown;
  ttlMs?: unknown;
  nativeSessionId?: unknown;
  client?: unknown;
  pid?: unknown;
  ppid?: unknown;
  hostId?: unknown;
  identifiedAt?: unknown;
  /** The native sessions the MCP process has identified, each with the instant of its last call. */
  associations?: unknown;
};

/** One native session that an MCP process identified, as the heartbeat reports it. */
type Association = {
  client: ClientName;
  nativeSessionId: string;
  identifiedAt: string;
  lastCallAt: string;
};

/** The process facts a session lease needs. A lease without them cannot prove a live session. */
type ProcessFacts = { pid: number; ppid: number; hostId: string };

const MAX_IDENTITY_LENGTH = 255;

/**
 * When a session's lease expires. A Claude Code session is renewed by every heartbeat, as before. A Codex
 * lease runs from its last identified call, so a heartbeat from a live process cannot keep it alive.
 */
const EXPIRY_BY_CLIENT: Record<
  ClientName,
  (association: Association, now: Date, ttlMs: number) => string
> = {
  "claude-code": (_association, now, ttlMs) =>
    new Date(now.getTime() + ttlMs).toISOString(),
  codex: (association, _now, ttlMs) =>
    new Date(Date.parse(association.lastCallAt) + ttlMs).toISOString()
};

type LeaseRequestInput = {
  request: http.IncomingMessage;
  response: http.ServerResponse;
  url: URL;
  leases: Map<string, DaemonLease>;
  trackExternalActivity: () => void;
};

type AutoIdleInput = {
  config: DaemonConfig;
  server: http.Server;
  events: UiEventBus;
  leases: Map<string, DaemonLease>;
  syncRuntimeState: () => Promise<void>;
  getLastExternalActivityAt: () => string;
};

export async function handleLeaseRequest(
  input: LeaseRequestInput
): Promise<boolean> {
  const leaseMatch = /^\/api\/leases\/([^/]+)$/.exec(input.url.pathname);
  if (!leaseMatch) return false;

  if (input.request.method === "PUT") {
    const body = (await readBody(input.request)) as LeasePayload;
    const clientId = decodeURIComponent(leaseMatch[1]);
    const lease = recordHeartbeat(input.leases, clientId, body, new Date());
    input.trackExternalActivity();
    json(input.response, 200, { lease });
    return true;
  }

  if (input.request.method === "DELETE") {
    deleteLeasesOf(input.leases, decodeURIComponent(leaseMatch[1]));
    input.trackExternalActivity();
    json(input.response, 200, { deleted: true });
    return true;
  }

  return false;
}

export function pruneExpiredLeases(leases: Map<string, DaemonLease>): void {
  const now = Date.now();
  for (const [clientId, lease] of leases) {
    if (Date.parse(lease.expiresAt) > now) continue;
    leases.delete(clientId);
  }
}

/** Removes a process's own lease and every session lease it holds, so a stopped process leaves nothing. */
export function deleteLeasesOf(
  leases: Map<string, DaemonLease>,
  clientId: string
): void {
  const sessionPrefix = `${clientId}#`;
  for (const key of [...leases.keys()]) {
    if (key === clientId || key.startsWith(sessionPrefix)) leases.delete(key);
  }
}

export function installAutoIdleShutdown(input: AutoIdleInput): void {
  if (input.config.mode !== "detached") return;
  if (input.config.autoIdleMs <= 0) return;

  const idleTimer = setInterval(
    () => {
      pruneExpiredLeases(input.leases);
      void input.syncRuntimeState().catch(() => undefined);
      const idleForMs =
        Date.now() - Date.parse(input.getLastExternalActivityAt());
      if (idleForMs < input.config.autoIdleMs) return;
      if (input.leases.size > 0) return;
      if (input.events.clientCount() > 0) return;
      input.server.close();
    },
    Math.min(input.config.autoIdleMs, 30_000)
  );

  input.server.on("close", () => clearInterval(idleTimer));
}

/**
 * Records one heartbeat: the process's own lease, and one lease per native session it identified. Returns
 * the process's own lease, which the heartbeat answers with.
 */
export function recordHeartbeat(
  leases: Map<string, DaemonLease>,
  clientId: string,
  body: LeasePayload,
  now: Date
): DaemonLease {
  const lease = upsertLease(leases, clientId, body, now);
  upsertSessionLeases(leases, clientId, body, now);
  return lease;
}

function upsertLease(
  leases: Map<string, DaemonLease>,
  clientId: string,
  body: LeasePayload,
  now: Date
): DaemonLease {
  const previous = leases.get(clientId);
  const lease: DaemonLease = {
    ...leaseFrame(previous, clientId, body, now),
    expiresAt: new Date(now.getTime() + ttlOf(body)).toISOString(),
    ...identityFields(body)
  };
  leases.set(clientId, lease);
  return lease;
}

/**
 * One lease per native session the process identified. A lease is keyed by its session, and its
 * session never changes, so a lease cannot move from one session to another. A payload without
 * associations, or with invalid process facts, creates none.
 */
function upsertSessionLeases(
  leases: Map<string, DaemonLease>,
  clientId: string,
  body: LeasePayload,
  now: Date
): void {
  const host = processFactsOf(body);
  if (host === undefined) return;
  for (const association of associationsOf(body)) {
    const key = `${clientId}#${association.nativeSessionId}`;
    const previous = leases.get(key);
    leases.set(key, {
      ...leaseFrame(previous, key, body, now),
      expiresAt: EXPIRY_BY_CLIENT[association.client](
        association,
        now,
        ttlOf(body)
      ),
      nativeSessionId: association.nativeSessionId,
      client: association.client,
      pid: host.pid,
      ppid: host.ppid,
      hostId: host.hostId,
      identifiedAt: association.identifiedAt,
      lastCallAt: association.lastCallAt
    });
  }
}

function leaseFrame(
  previous: DaemonLease | undefined,
  clientId: string,
  body: LeasePayload,
  now: Date
): Pick<
  DaemonLease,
  | "clientId"
  | "agentId"
  | "workspaceId"
  | "clientType"
  | "startedAt"
  | "lastSeenAt"
> {
  return {
    clientId,
    agentId:
      typeof body.agentId === "string" ? body.agentId : previous?.agentId,
    workspaceId:
      typeof body.workspaceId === "string"
        ? body.workspaceId
        : previous?.workspaceId,
    clientType:
      body.clientType === "mcp" || body.clientType === "ui"
        ? body.clientType
        : "unknown",
    startedAt: previous?.startedAt ?? now.toISOString(),
    lastSeenAt: now.toISOString()
  };
}

function ttlOf(body: LeasePayload): number {
  if (typeof body.ttlMs === "number" && Number.isFinite(body.ttlMs)) {
    return body.ttlMs;
  }
  return IDENTIFIED_LEASE_TTL_MS;
}

/** Invalid identity values are dropped, so a lease never carries a malformed identity. */
function identityFields(body: LeasePayload): Partial<DaemonLease> {
  return {
    nativeSessionId: validText(body.nativeSessionId),
    client: isClientName(body.client) ? body.client : undefined,
    pid: validPid(body.pid),
    ppid: validPid(body.ppid),
    hostId: validText(body.hostId),
    identifiedAt: validDate(body.identifiedAt)
  };
}

function processFactsOf(body: LeasePayload): ProcessFacts | undefined {
  const pid = validPid(body.pid);
  const ppid = validPid(body.ppid);
  const hostId = validText(body.hostId);
  if (pid === undefined || ppid === undefined || hostId === undefined) {
    return undefined;
  }
  return { pid, ppid, hostId };
}

function associationsOf(body: LeasePayload): Association[] {
  if (!Array.isArray(body.associations)) return [];
  const associations: Association[] = [];
  for (const entry of body.associations) {
    const association = associationOf(entry);
    if (association !== undefined) associations.push(association);
  }
  return associations;
}

function associationOf(value: unknown): Association | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const entry = value as Record<string, unknown>;
  const client = entry.client;
  if (!isClientName(client)) return undefined;
  const nativeSessionId = validText(entry.nativeSessionId);
  const identifiedAt = validDate(entry.identifiedAt);
  const lastCallAt = validDate(entry.lastCallAt);
  if (nativeSessionId === undefined) return undefined;
  if (identifiedAt === undefined || lastCallAt === undefined) return undefined;
  return { client, nativeSessionId, identifiedAt, lastCallAt };
}

function validText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.length === 0 || value.length > MAX_IDENTITY_LENGTH)
    return undefined;
  return value;
}

function validPid(value: unknown): number | undefined {
  if (!Number.isInteger(value) || (value as number) <= 0) return undefined;
  return value as number;
}

function validDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (Number.isNaN(Date.parse(value))) return undefined;
  return value;
}
