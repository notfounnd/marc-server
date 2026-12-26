/**
 * Records the thread id the App Server returned, as one step of the thread's queue. The step confirms that
 * the binding is still open, in the generation the run was approved under, and still owned by the run's
 * token. Anything else writes nothing, so a thread id never lands on a binding that another run holds.
 */

import {
  slotKey,
  type SessionBinding,
  type SlotKey
} from "../core/session-slots.js";
import { scopeOf } from "./activation-views.js";
import { withSlot } from "./session-transitions.js";
import {
  statusOf,
  type StepStatus,
  type TurnHost,
  type TurnScope
} from "./supervision-turn-steps.js";
import type { ThreadFile, ThreadStep } from "./thread-store.js";

/** The ownership a run must still hold when it records its thread id. */
export type RunOwner = { ownerToken: string; generation: number };

export async function recordThreadIdIn(
  host: TurnHost,
  scope: TurnScope,
  slot: SlotKey,
  owner: RunOwner,
  threadId: string
): Promise<StepStatus> {
  const written = await host.services.threads.update<StepStatus>(
    scopeOf(scope.workspace, scope.threadId),
    (file) => recordStep(file, slot, owner, threadId)
  );
  return statusOf(written);
}

function recordStep(
  file: ThreadFile,
  slot: SlotKey,
  owner: RunOwner,
  threadId: string
): ThreadStep<StepStatus> {
  const key = slotKey(slot);
  const binding = file.slots[key];
  if (!isOwnedBy(binding, owner)) return { value: "stale" };
  const { nativeSessionPending: _pending, ...named } = binding;
  return {
    value: "done",
    file: withSlot(file, key, { ...named, nativeSessionId: threadId })
  };
}

function isOwnedBy(
  binding: SessionBinding | undefined,
  owner: RunOwner
): binding is SessionBinding {
  if (binding === undefined) return false;
  if (binding.endedAt !== undefined) return false;
  return (
    binding.generation === owner.generation &&
    binding.owner.ownerToken === owner.ownerToken
  );
}
