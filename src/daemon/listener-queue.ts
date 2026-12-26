/**
 * Whether a TUI open without remote listens through the codex queue, judged from the host's own process table and the
 * thread's policy, never by a lease. The policy must be on, and either the recorded owner or the one chain of the
 * slot's own resume must be alive in the table and not remote.
 */
import { readThreadPolicy } from "../core/activation-policy-store.js";
import { queueListeningOf } from "../core/codex-queue-listening.js";
import type {
  CodexNativeFact,
  CodexProcessesRead,
  ProcessRow,
  ProcessTableRead
} from "../core/process-table.js";
import type { SessionBinding } from "../core/session-slots.js";
import type { WorkspaceInfo } from "../core/types.js";
import { isEnabled, viewOf } from "./activation-views.js";
import type { ListenerStep } from "./listener-steps.js";
import type { SessionPresence } from "./presence.js";

/** The reason and the next step that a listener call for a session listening through the codex queue gets. */
export const QUEUE_LISTENING_REASON = "queue_listening";
export const QUEUE_LISTENING_NEXT =
  "This session is open without remote, so the mARC daemon delivers this thread's mentions to it through the Codex queue. Do not enroll, confirm or arm a wait for it.";

/**
 * Whether the codex queue listens for the slot. `turnRunning` is the daemon's own supervised turn holding the slot, which
 * the probe reads as turn_running; the caller passes it, so the predicate never reads a second copy of the turn.
 */
export async function queueListeningFor(
  presence: SessionPresence,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined,
  turnRunning: boolean
): Promise<boolean> {
  if (binding === undefined || binding.client !== "codex") return false;
  const policyEnabled = isEnabled(
    viewOf(await readThreadPolicy(workspace, binding.threadId))
  );
  const read = await presence.codexProcesses();
  const table = await presence.hostTable();
  return queueListeningOf({
    policyEnabled,
    sameHost: binding.hostId === presence.hostId,
    client: binding.client,
    nativeSessionId: binding.nativeSessionId,
    nativePending: binding.nativeSessionPending === true,
    turnRunning,
    owner: {
      clientPid: binding.owner.clientPid,
      clientStartedAt: binding.owner.clientStartedAt
    },
    natives: nativesOf(read),
    table: rowsOf(table)
  });
}

/** The native processes of a reading, or undefined when the command lines were unreadable. */
function nativesOf(read: CodexProcessesRead): CodexNativeFact[] | undefined {
  if (read.status !== "available") return undefined;
  return read.natives;
}

/** The rows of the host table, or undefined when the table could not be read. */
function rowsOf(read: ProcessTableRead): ProcessRow[] | undefined {
  if (read.status !== "available") return undefined;
  return read.rows;
}

/**
 * The refusal of a listener call whose recipient is a session that already listens through the codex queue. Its step
 * carries no file, so nothing is written. Undefined lets the call go on.
 */
export async function queueListenerRefusalOf(
  presence: SessionPresence,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined,
  turnRunning: boolean
): Promise<ListenerStep | undefined> {
  const listens = await queueListeningFor(
    presence,
    workspace,
    binding,
    turnRunning
  );
  if (!listens) return undefined;
  return {
    value: {
      decision: "refused",
      reason: QUEUE_LISTENING_REASON,
      next: QUEUE_LISTENING_NEXT
    }
  };
}
