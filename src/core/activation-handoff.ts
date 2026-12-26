/**
 * The handoff marker of a granted reservation. From the grant until its first identified call, a Codex session that a
 * mention woke is occupied, so no supervision pass starts a second turn on it. The marker lives in the thread's state
 * file, next to the reservation it belongs to, and it is never a permanent grant: it expires after a window, and any
 * change of its session, generation, host or conflicts, or an identified call after the grant, invalidates it.
 */
import { IDENTIFIED_LEASE_TTL_MS } from "./client-identity.js";
import type { ProcessIdentity } from "./process-table.js";

/** How long a grant keeps the session occupied before its first identified call is due. */
export const HANDOFF_WINDOW_MS = 120_000;

export type HandoffMarker = {
  runId: string;
  messageId: string;
  nativeSessionId: string;
  /** The ownership generation of the binding at the grant. */
  generation: number;
  /** The owner's process at the grant: the terminal that holds the session. */
  host: ProcessIdentity;
  /** ISO time of the grant. */
  at: string;
};

/** What the judgment knows about the session now. Each field is compared with the marker, never trusted alone. */
export type HandoffProof = {
  now: number;
  nativeSessionId: string;
  generation?: number;
  /** The live host identity, read from the host record. */
  host?: ProcessIdentity;
  conflicts: number;
  /** The last identified call of the session, in epoch milliseconds, when a lease shows one. */
  lastCallAt?: number;
};

/**
 * The valid markers of a stored list. A malformed entry is skipped rather than refusing the whole file, so one bad
 * marker never removes the others or the reservations next to them.
 */
export function handoffsOf(value: unknown): HandoffMarker[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isMarker);
}

/**
 * Adds the marker of one run and drops the markers whose window has passed, on each write. A run that already has a
 * live marker keeps it, so writing the same grant twice leaves the list as it was.
 */
export function withHandoffMarker(
  markers: readonly HandoffMarker[] | undefined,
  marker: HandoffMarker,
  now: number
): HandoffMarker[] {
  const live = handoffsOf(markers).filter((entry) =>
    isWithinWindow(entry, now)
  );
  if (live.some((entry) => entry.runId === marker.runId)) return live;
  return [...live, marker];
}

/** True when one of the markers still holds for the session as it is now. */
export function handoffHolds(
  markers: readonly HandoffMarker[],
  proof: HandoffProof
): boolean {
  return markers.some((marker) => holds(marker, proof));
}

/** The time of the last identified call, from a lease's expiry, which is that call plus the lease window. */
export function lastCallOf(expiresAt: number): number {
  return expiresAt - IDENTIFIED_LEASE_TTL_MS;
}

function holds(marker: HandoffMarker, proof: HandoffProof): boolean {
  if (marker.nativeSessionId !== proof.nativeSessionId) return false;
  if (proof.generation === undefined) return false;
  if (marker.generation !== proof.generation) return false;
  if (proof.host === undefined || !sameProcess(marker.host, proof.host)) {
    return false;
  }
  if (proof.conflicts > 0) return false;
  if (!isWithinWindow(marker, proof.now)) return false;
  const at = Date.parse(marker.at);
  return proof.lastCallAt === undefined || proof.lastCallAt <= at;
}

function isWithinWindow(marker: HandoffMarker, now: number): boolean {
  return Date.parse(marker.at) + HANDOFF_WINDOW_MS > now;
}

function sameProcess(left: ProcessIdentity, right: ProcessIdentity): boolean {
  return left.pid === right.pid && left.startedAt === right.startedAt;
}

function isMarker(value: unknown): value is HandoffMarker {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  const host = entry.host as Record<string, unknown> | null | undefined;
  return (
    typeof entry.runId === "string" &&
    typeof entry.messageId === "string" &&
    typeof entry.nativeSessionId === "string" &&
    typeof entry.generation === "number" &&
    typeof entry.at === "string" &&
    !Number.isNaN(Date.parse(entry.at)) &&
    typeof host === "object" &&
    host !== null &&
    typeof host.pid === "number" &&
    typeof host.startedAt === "number"
  );
}
