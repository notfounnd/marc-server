import {
  chainLeavesOf,
  type CodexNativeFact,
  type ProcessRow
} from "./process-table.js";
import type { SlotState } from "./session-slots.js";

/**
 * What the queue listening judgment reads of one slot. The natives and the table are absent when the host table is
 * unreadable; the table holds the parents that place each native process in its chain. turnRunning is true while the
 * daemon's own supervised turn holds the slot.
 */
export type QueueListeningInput = {
  policyEnabled: boolean;
  sameHost: boolean;
  client: string;
  nativeSessionId: string;
  nativePending: boolean;
  owner: { clientPid?: number; clientStartedAt?: number };
  natives: CodexNativeFact[] | undefined;
  table: ProcessRow[] | undefined;
  turnRunning: boolean;
};

/**
 * True when a TUI open without remote listens through the codex queue. The thread's policy must be on, and the slot
 * must be a Codex client on this host, with a known native id that is not pending, and no daemon turn may hold it. A
 * host-side process (a headless `exec` run, or the `app-server` and its proxy) is never a TUI: it is no owner proof and
 * no chain of the session. A remote client is never a queue listener: when any TUI of the slot's session names a
 * `--remote`, the answer is false, also for a remote leaf under a launcher chain. The live processes that name the
 * slot's own session are collapsed into chains, as the resume reading collapses them, so a launcher and the native it
 * starts are one process. Two or more independent chains are ambiguous and answer false. Then one of two proofs answers.
 * (a) Its recorded owner, by pid and start instant, is alive in the host's table and is a TUI; when that row names a
 * resume, the name must be the slot's own id. The recorded owner is the parent of the caller, and for a remote client
 * that parent is the host's app server, which is excluded here. (b) The one chain of the slot's session is the queue's
 * reach after the recorded owner is gone, as after a copied open. A missing part, or a chain the table cannot place,
 * answers false.
 */
export function queueListeningOf(input: QueueListeningInput): boolean {
  if (!isKnownRoute(input)) return false;
  if (input.turnRunning) return false;
  if (remoteChainOf(input)) return false;
  const leaves = sessionLeavesOf(input);
  if (leaves === undefined || leaves.length > 1) return false;
  return ownerProofOf(input) || resumeProofOf(leaves);
}

/**
 * True when the daemon's own supervised turn holds the slot. The probe reads `turn_running` only with the owner's token,
 * its heartbeat and its live process, so a background run of the daemon is the turn, and no TUI.
 */
export function turnRunningOf(probe: SlotState): boolean {
  return probe.state === "online" && probe.details.reason === "turn_running";
}

function isKnownRoute(input: QueueListeningInput): boolean {
  if (!input.policyEnabled || !input.sameHost) return false;
  if (input.client !== "codex" || input.nativePending) return false;
  return input.nativeSessionId !== "";
}

/** The TUI rows that name the slot's own session. A host-side process is never a TUI, so it is not one of them. */
function sameSessionRowsOf(input: QueueListeningInput): CodexNativeFact[] {
  const rows = input.natives ?? [];
  return rows.filter(
    (row) =>
      row.nativeSessionId === input.nativeSessionId && row.notTui !== true
  );
}

/** True when a TUI of the slot's session, or any process of its chain, names a `--remote`: a remote client. */
function remoteChainOf(input: QueueListeningInput): boolean {
  return sameSessionRowsOf(input).some((row) => row.remote !== undefined);
}

/**
 * The leaves of the slot's own session: one leaf is one interactive process. A single row needs no placement. More rows
 * need each one placed in the table, or the chains are unknown and no leaf is chosen.
 */
function sessionLeavesOf(
  input: QueueListeningInput
): CodexNativeFact[] | undefined {
  const rows = sameSessionRowsOf(input);
  if (rows.length <= 1) return rows;
  const table = input.table;
  if (table === undefined || !placedIn(rows, table)) return undefined;
  return chainLeavesOf(rows, table);
}

function placedIn(rows: CodexNativeFact[], table: ProcessRow[]): boolean {
  return rows.every((row) =>
    table.some(
      (entry) => entry.pid === row.pid && entry.startedAt === row.startedAt
    )
  );
}

/**
 * Proof (a): the recorded owner is alive, is a TUI and not a remote client, and its resume, if any, is the slot's own id.
 */
function ownerProofOf(input: QueueListeningInput): boolean {
  const owner = ownerRowOf(input);
  if (owner === undefined) return false;
  if (owner.notTui === true) return false;
  if (owner.remote !== undefined) return false;
  if (owner.nativeSessionId === undefined) return true;
  return owner.nativeSessionId === input.nativeSessionId;
}

/** Proof (b): the slot's one chain leaf. A remote chain and two or more leaves are excluded before, so zero answers false. */
function resumeProofOf(leaves: CodexNativeFact[]): boolean {
  return leaves.length === 1;
}

function ownerRowOf(input: QueueListeningInput): CodexNativeFact | undefined {
  const { clientPid, clientStartedAt } = input.owner;
  if (clientPid === undefined || clientStartedAt === undefined)
    return undefined;
  return input.natives?.find(
    (row) => row.pid === clientPid && row.startedAt === clientStartedAt
  );
}
