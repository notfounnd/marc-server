import type { NearestClaude } from "../core/client-ancestor.js";
import { isOriginOf } from "../core/client-nearest.js";
import type { OriginWire } from "../core/client-origin-wire.js";
import type { AgentsSource, ClientProcess } from "../core/session-slots.js";
import type { ObservedIdentity, ResolvedIdentity } from "./presence.js";

/** The reads that judge a Claude Code identity: the listing, cached or read now, and the nearest Claude of a pid. */
export type ClaudeReads = {
  platform: NodeJS.Platform;
  agents(): Promise<AgentsSource>;
  /** A listing read now, which the Linux and macOS check needs: a cached listing older than the chain read does not count. */
  freshAgents(): Promise<AgentsSource>;
  nearest(pid: number): Promise<NearestClaude>;
};

type CapturedOrigin = Extract<OriginWire, { state: "captured" }>;

/**
 * The Claude Code identity of an observed MCP process, by its origin. Without an origin field (an MCP process from before
 * the update) the listed direct parent decides, as before. A captured origin must be listed and match the process
 * read here: on Windows, the listed start must follow the OS start by at least 1 ms and one nearest read must still find the
 * origin; on Linux and macOS, the nearest Claude
 * must be the origin in two chain reads around a fresh listing. A lost or unavailable origin is unverified, and it never
 * falls back to the parent.
 */
export async function resolveClaudeIdentity(
  reads: ClaudeReads,
  identity: ObservedIdentity
): Promise<ResolvedIdentity> {
  if (identity.origin === undefined) {
    return resolveIdentityFrom(await reads.agents(), identity);
  }
  if (identity.origin.state !== "captured") return unverifiedOf(identity);
  if (reads.platform === "win32") {
    return verifiedOnWindows(reads, identity, identity.origin);
  }
  return verifiedByChains(reads, identity, identity.origin);
}

/**
 * The listing is cached, so it can be older than the call. One nearest read after it is enough: if the same pid with the
 * same OS start is still the nearest Claude then, it was that process when the listing was made.
 */
async function verifiedOnWindows(
  reads: ClaudeReads,
  identity: ObservedIdentity,
  origin: CapturedOrigin
): Promise<ResolvedIdentity> {
  const listed = listedProcess(await reads.agents(), origin.pid);
  const osStartedAt = epochOf(origin.start);
  if (listed === undefined || osStartedAt === undefined) {
    return unverifiedOf(identity);
  }
  if (listed.startedAt - osStartedAt < 1) return unverifiedOf(identity);
  const nearest = await reads.nearest(identity.pid);
  if (!isOriginOf(nearest, origin)) return unverifiedOf(identity);
  return verifiedFrom(identity, listed);
}

async function verifiedByChains(
  reads: ClaudeReads,
  identity: ObservedIdentity,
  origin: CapturedOrigin
): Promise<ResolvedIdentity> {
  const first = await reads.nearest(identity.pid);
  const listed = listedProcess(await reads.freshAgents(), origin.pid);
  const second = await reads.nearest(identity.pid);
  if (listed === undefined) return unverifiedOf(identity);
  if (!isOriginOf(first, origin) || !isOriginOf(second, origin)) {
    return unverifiedOf(identity);
  }
  return verifiedFrom(identity, listed);
}

/**
 * The legacy identity: the listed process at the direct parent, as before the origin existed. It is the only rule for a
 * body without an origin field, and it reads no process chain.
 */
export function resolveIdentityFrom(
  agents: AgentsSource,
  identity: ObservedIdentity
): ResolvedIdentity {
  const base = unverifiedOf(identity);
  const listed = listedProcess(agents, identity.ppid);
  if (!listed) return base;
  return {
    ...verifiedFrom(identity, listed),
    clientPid: identity.ppid
  };
}

/**
 * The process of the listing is authoritative for the session ID and startedAt, so a /clear inside Claude Code is seen.
 * The environment ID is kept for diagnosis only.
 */
function verifiedFrom(
  identity: ObservedIdentity,
  listed: ClientProcess
): ResolvedIdentity {
  return {
    client: "claude-code",
    nativeSessionId: listed.sessionId,
    envSessionId:
      listed.sessionId === identity.nativeSessionId
        ? undefined
        : identity.nativeSessionId,
    clientPid: listed.pid,
    clientStartedAt: listed.startedAt,
    hostId: identity.hostId
  };
}

function unverifiedOf(identity: ObservedIdentity): ResolvedIdentity {
  return {
    client: "claude-code",
    nativeSessionId: identity.nativeSessionId,
    clientPid: identity.ppid,
    hostId: identity.hostId
  };
}

function listedProcess(
  agents: AgentsSource,
  pid: number
): ClientProcess | undefined {
  if (agents.status !== "available") return undefined;
  return agents.processes.find((process) => process.pid === pid);
}

function epochOf(text: string): number | undefined {
  if (!/^\d+$/.test(text)) return undefined;
  return Number(text);
}
