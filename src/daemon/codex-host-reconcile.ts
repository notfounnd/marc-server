/**
 * Reconciles the host records a daemon left behind. A record's host is stopped only when the process table proves its
 * identity, and a record whose host cannot be proven is kept and reported as unknown. Used at daemon start, and before
 * a workspace starts a new host, so no second host runs beside one a dead daemon left.
 */
import type { ProcessTablePort } from "./process-table-os.js";
import type { ProcessTableRead } from "../core/process-table.js";
import { orphanDecision, type HostRecord } from "../core/codex-host-record.js";
import { findHostRecords, writeHostRecord } from "./codex-host-record-file.js";
import { EXIT_WAIT_MS } from "./codex-host-process.js";

/** What reconciling one record did. `unknown` means the record was kept and nothing was stopped. */
export type ReconcileOutcome =
  | "none"
  | "cleared"
  | "stopped"
  | "unknown"
  | "unreadable";

export type ReconcileReport = { file: string; outcome: ReconcileOutcome };

export type ReconcileDeps = {
  dataDir: string;
  table: ProcessTablePort;
  kill: (pid: number) => void;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

/** The reconcile dependencies of a registry, read from its data directory, its table and its process ports. */
export function reconcileDepsOf(deps: {
  dataDir: string;
  table: ProcessTablePort;
  ports: Pick<ReconcileDeps, "kill" | "now" | "sleep">;
}): ReconcileDeps {
  return {
    dataDir: deps.dataDir,
    table: deps.table,
    kill: deps.ports.kill,
    now: deps.ports.now,
    sleep: deps.ports.sleep
  };
}

const POLL_MS = 500;

/** Reconciles every record under the data directory. */
export async function reconcileAll(
  deps: ReconcileDeps
): Promise<ReconcileReport[]> {
  const found = await findHostRecords(deps.dataDir);
  return Promise.all(
    found.map(async (item) => ({
      file: item.file,
      outcome: await outcomeOf(deps, item.file, item.record)
    }))
  );
}

/** Reconciles one record: stops its host when proven, clears a stale host, and keeps what it cannot prove. */
export async function reconcileRecord(
  deps: ReconcileDeps,
  file: string,
  record: HostRecord
): Promise<ReconcileOutcome> {
  const table = await deps.table.list();
  const decision = orphanDecision(record, table);
  if (decision.status === "none") return "none";
  if (decision.status === "unknown") return "unknown";
  if (decision.status === "stale") {
    await writeHostRecord(file, withoutHost(record));
    return "cleared";
  }
  deps.kill(decision.pid);
  const gone = await waitGone(deps, decision.pid);
  if (!gone) return "unknown";
  await writeHostRecord(file, withoutHost(record));
  return "stopped";
}

/**
 * The refusal a previous daemon's record causes. A recorded host that cannot be proven gone blocks a new start, so
 * nothing runs beside it. A record that proves nothing, or whose host is gone, blocks nothing.
 */
export async function blockingRefusal(
  deps: ReconcileDeps,
  file: string,
  previous: HostRecord | undefined
): Promise<{ status: "refused"; reason: string } | undefined> {
  if (previous === undefined) return undefined;
  const outcome = await reconcileRecord(deps, file, previous);
  if (outcome !== "unknown") return undefined;
  return { status: "refused", reason: "host_state_unknown" };
}

async function outcomeOf(
  deps: ReconcileDeps,
  file: string,
  record: HostRecord | undefined
): Promise<ReconcileOutcome> {
  if (record === undefined) return "unreadable";
  return reconcileRecord(deps, file, record);
}

async function waitGone(deps: ReconcileDeps, pid: number): Promise<boolean> {
  const deadline = deps.now() + EXIT_WAIT_MS;
  return pollGone(deps, pid, deadline);
}

async function pollGone(
  deps: ReconcileDeps,
  pid: number,
  deadline: number
): Promise<boolean> {
  const table = await deps.table.list();
  if (!isListed(table, pid)) return true;
  if (deps.now() >= deadline) return false;
  await deps.sleep(POLL_MS);
  return pollGone(deps, pid, deadline);
}

function isListed(table: ProcessTableRead, pid: number): boolean {
  if (table.status === "unavailable") return true;
  return table.rows.some((row) => row.pid === pid);
}

function withoutHost(record: HostRecord): HostRecord {
  const { host: _host, ...rest } = record;
  return rest;
}
