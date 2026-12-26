/**
 * The ledger of what is in use on each workspace's Codex host. The idle sweep reads it before it stops a host, so a
 * host with a connection, a running turn, a queued entry, an approval or a pending reservation is never stopped for its
 * time limit. The controller reports the connections and the turns it sees; the delivery, the approvals and the
 * reservations report their own counts through `adjust`.
 */
import type { HostUse } from "../core/codex-host-policy.js";

/** The counts a source adjusts. Connections and turns have their own methods, because they are observed, not counted. */
export type AdjustedUse =
  | "queuedEntries"
  | "pendingApprovals"
  | "pendingReservations";

export type HostUseLedger = {
  /** The consumers of one host, read at the sweep. */
  useOf(workspaceKey: string): HostUse;
  turnStarted(workspaceKey: string, turnId: string): void;
  turnEnded(workspaceKey: string, turnId: string): void;
  /** Adds to a count, never below zero. */
  adjust(workspaceKey: string, field: AdjustedUse, delta: number): void;
  /** Forgets one host's consumers, when the host stops. */
  clear(workspaceKey: string): void;
};

type Counts = {
  turns: Set<string>;
  adjusted: Record<AdjustedUse, number>;
};

export function createHostUseLedger(): HostUseLedger {
  const counts = new Map<string, Counts>();

  function countsOf(workspaceKey: string): Counts {
    const existing = counts.get(workspaceKey);
    if (existing !== undefined) return existing;
    const created: Counts = {
      turns: new Set(),
      adjusted: {
        queuedEntries: 0,
        pendingApprovals: 0,
        pendingReservations: 0
      }
    };
    counts.set(workspaceKey, created);
    return created;
  }

  return {
    useOf: (workspaceKey) => {
      const current = counts.get(workspaceKey);
      if (current === undefined) return emptyUse();
      return {
        connections: 0,
        activeTurns: current.turns.size,
        queuedEntries: current.adjusted.queuedEntries,
        pendingApprovals: current.adjusted.pendingApprovals,
        pendingReservations: current.adjusted.pendingReservations
      };
    },
    turnStarted: (workspaceKey, turnId) => {
      countsOf(workspaceKey).turns.add(turnId);
    },
    turnEnded: (workspaceKey, turnId) => {
      countsOf(workspaceKey).turns.delete(turnId);
    },
    adjust: (workspaceKey, field, delta) => {
      const current = countsOf(workspaceKey);
      current.adjusted[field] = Math.max(0, current.adjusted[field] + delta);
    },
    clear: (workspaceKey) => {
      counts.delete(workspaceKey);
    }
  };
}

function emptyUse(): HostUse {
  return {
    connections: 0,
    activeTurns: 0,
    queuedEntries: 0,
    pendingApprovals: 0,
    pendingReservations: 0
  };
}
