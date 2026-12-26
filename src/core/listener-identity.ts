import { ancestorsOf, type ProcessTableRead } from "./process-table.js";
import type { SessionBinding } from "./session-slots.js";
import type { IdentityCheck } from "./waiter-identity.js";

/** The delegation facts a judgment reads. The record belongs to one principal and one recipient. */
export type DelegationFacts = {
  principalSessionId: string;
  generation: number;
  hostPid: number;
  hostStartedAt: number;
  expiresAt: string;
};

/** Everything a delegated judgment reads, taken inside the thread's queue step. */
export type DelegatedFacts = {
  /** The waiter's pid. A grant check has no waiter process, so only the waiter mode reads it. */
  pid: number | undefined;
  /** The holder the reservation or the grant names. */
  holder: string;
  delegation: DelegationFacts | undefined;
  binding: SessionBinding | undefined;
  table: ProcessTableRead;
  nowMs: number;
};

/**
 * The modes of the delegated table. The waiter mode reads a pid and climbs to the host. The grant mode
 * has no waiter, so it proves only that the delegation is live and the host is alive.
 */
export type DelegatedMode = "waiter" | "grant";

type FailedCheck = Exclude<IdentityCheck, "verified">;
type Row = { code: FailedCheck; fails: (facts: DelegatedFacts) => boolean };

const NO_PID: Row = {
  code: "no_pid",
  fails: (facts) => facts.pid === undefined
};

const NO_BINDING: Row = {
  code: "no_binding",
  fails: (facts) =>
    !delegationLive(facts.delegation, facts.binding, facts.nowMs)
};

const SESSION_MISMATCH: Row = {
  code: "session_mismatch",
  fails: (facts) => facts.binding?.nativeSessionId !== facts.holder
};

const TABLE_UNAVAILABLE: Row = {
  code: "process_table_unavailable",
  fails: (facts) => facts.table.status !== "available"
};

const NOT_DESCENDANT: Row = {
  code: "not_descendant",
  fails: (facts) => !descends(facts)
};

const START_MISMATCH: Row = {
  code: "start_mismatch",
  fails: (facts) =>
    startOfPid(facts.table, facts.delegation?.hostPid ?? 0) !==
    facts.delegation?.hostStartedAt
};

/** The rows of each mode, in the order they run. A row runs only when the rows above it passed. */
const MODE_ROWS: Record<DelegatedMode, readonly Row[]> = {
  waiter: [
    NO_PID,
    NO_BINDING,
    SESSION_MISMATCH,
    TABLE_UNAVAILABLE,
    NOT_DESCENDANT,
    START_MISMATCH
  ],
  grant: [NO_BINDING, SESSION_MISMATCH, TABLE_UNAVAILABLE, START_MISMATCH]
};

/**
 * The first check that fails in the mode, or `verified` when every row passes. The codes are the nine
 * of the waiter table, so a delegated failure reads as any other identity failure.
 */
export function delegatedCheckOf(
  mode: DelegatedMode,
  facts: DelegatedFacts
): IdentityCheck {
  const failed = MODE_ROWS[mode].find((row) => row.fails(facts));
  return failed?.code ?? "verified";
}

/**
 * True only when the delegation exists, has not expired, and still matches the slot's generation. A
 * revoked delegation is removed, so its absence already reads as not live.
 */
export function delegationLive(
  delegation: DelegationFacts | undefined,
  binding: SessionBinding | undefined,
  nowMs: number
): boolean {
  if (delegation === undefined || binding === undefined) return false;
  if (binding.generation !== delegation.generation) return false;
  return Date.parse(delegation.expiresAt) > nowMs;
}

/** The start instant of a pid's row in a readable table, or undefined when the row is missing. */
export function startOfPid(
  table: ProcessTableRead,
  pid: number
): number | undefined {
  if (table.status !== "available") return undefined;
  return table.rows.find((row) => row.pid === pid)?.startedAt;
}

function descends(facts: DelegatedFacts): boolean {
  const { pid, delegation, table } = facts;
  if (pid === undefined || delegation === undefined) return false;
  if (table.status !== "available") return false;
  return ancestorsOf(table.rows, pid).includes(delegation.hostPid);
}
