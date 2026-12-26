/**
 * The ends a reconciliation writes for a run the daemon cannot take over. A Codex turn is never adopted after a
 * restart: its stdio went with the daemon. Its App Server is stopped only when the operating system's table still
 * lists the turn's pid with the turn's start instant, and the card ends as daemon_restarted. Nothing is resumed
 * here; the next mention resumes the recorded thread.
 */

import type {
  SupervisionRecord,
  SupervisionTurn
} from "../core/activation-supervision-types.js";
import {
  pruneSupervision,
  transitionRecord,
  upsertRecord
} from "../core/activation-supervision-records.js";
import { treeKillFor } from "../core/process-tree-kill.js";
import type { ProcessTableRead } from "../core/process-table.js";
import {
  slotKey,
  type SessionBinding,
  type SlotKey
} from "../core/session-slots.js";
import { supervisionOf } from "./supervision-pass.js";
import { killTree } from "./supervision-turn-process.js";
import { releasedFile } from "./supervision-turn-steps.js";
import type { ThreadFile } from "./thread-store.js";

export type EndInput = {
  file: ThreadFile;
  card: SupervisionRecord;
  slot: SlotKey;
  endedAt: string;
};

/** Writes a card's state into the file, with the supervision state pruned as the other writers prune it. */
export function withCard(
  file: ThreadFile,
  record: SupervisionRecord
): ThreadFile {
  const state = supervisionOf(file);
  return {
    ...file,
    supervision: pruneSupervision({
      records: upsertRecord(state.records, record),
      floors: state.floors
    })
  };
}

/**
 * Ends a card as failed with the reason, and releases its binding when this card still owns it. The
 * reservation stays debited. Undefined when the card cannot move to failed.
 */
export function endedRun(
  input: EndInput,
  reason: "crashed" | "daemon_restarted"
): ThreadFile | undefined {
  const failed = transitionRecord(input.card, "failed", { reason });
  if (failed === undefined) return undefined;
  const key = slotKey(input.slot);
  const released = releasedFile({
    file: input.file,
    slot: key,
    binding: input.file.slots[key],
    turn: input.card.turn,
    endedAt: input.endedAt,
    lastCostUsd: undefined
  });
  return withCard(released, failed);
}

/** Ends a Codex run the restart left behind, stopping its App Server first when the OS table proves it is the turn's. */
export function endRestartedCodex(
  input: EndInput & { table: ProcessTableRead | undefined }
): ThreadFile | undefined {
  stopSameProcess(input.table, input.card.turn);
  return endedRun(input, "daemon_restarted");
}

/**
 * Ends a Codex card that was still starting. A starting card records no process of its own, so the process to
 * stop is the owner the binding holds: its pid and start instant, when the binding has them and the OS table
 * still shows the same process. Without them nothing is stopped, and the card still ends as daemon_restarted.
 */
export function endStartingCodex(
  input: EndInput & {
    table: ProcessTableRead | undefined;
    binding: SessionBinding | undefined;
  }
): ThreadFile | undefined {
  stopOwnerProcess(input.table, input.binding);
  return endedRun(input, "daemon_restarted");
}

function stopOwnerProcess(
  table: ProcessTableRead | undefined,
  binding: SessionBinding | undefined
): void {
  const pid = binding?.owner.clientPid;
  const startedAt = binding?.owner.clientStartedAt;
  if (pid === undefined || startedAt === undefined) return;
  if (table === undefined || table.status !== "available") return;
  const row = table.rows.find((candidate) => candidate.pid === pid);
  if (row?.startedAt !== startedAt) return;
  const planned = treeKillFor(pid, process.platform);
  if (planned.status === "planned") killTree(planned.plan);
}

function stopSameProcess(
  table: ProcessTableRead | undefined,
  turn: SupervisionTurn | undefined
): void {
  if (turn === undefined || turn.pid === undefined) return;
  if (!isSameOsProcess(table, turn.pid, turn.startedAt)) return;
  const planned = treeKillFor(turn.pid, process.platform);
  if (planned.status === "planned") killTree(planned.plan);
}

/** True when the operating system's table lists the pid with the start instant the turn recorded. */
function isSameOsProcess(
  table: ProcessTableRead | undefined,
  pid: number,
  startedAt: string | undefined
): boolean {
  if (table === undefined || table.status !== "available") return false;
  if (startedAt === undefined) return false;
  const row = table.rows.find((candidate) => candidate.pid === pid);
  return row?.startedAt === Date.parse(startedAt);
}
