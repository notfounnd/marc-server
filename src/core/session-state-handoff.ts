/**
 * The handoff proof of a Codex session that is not hosted: a delegated grant of its mention still holds, judged now
 * against the binding's own generation and the owner's process. The owner's death and an undetermined owner are
 * decided before this proof by the owner rules, so they never reach it. A hosted session never uses this proof: its
 * busy fact comes from the host (the busy turns of its native session).
 */
import { handoffHolds, lastCallOf } from "./activation-handoff.js";
import type { ProcessIdentity } from "./process-table.js";
import type {
  BindingOwner,
  CodexLeaseSource,
  PresenceSources,
  SessionBinding
} from "./session-slots.js";

/** True when a handoff of this session still holds, given its identified leases. */
export function notifiedBy(
  binding: SessionBinding,
  sources: PresenceSources,
  leases: CodexLeaseSource[],
  now: number
): boolean {
  return handoffHolds(sources.handoffs ?? [], {
    now,
    nativeSessionId: binding.nativeSessionId,
    generation: binding.generation,
    host: ownerProcessOf(binding.owner),
    conflicts: binding.conflicts.length,
    lastCallAt:
      leases.length === 0
        ? undefined
        : lastCallOf(Math.max(...leases.map((lease) => lease.expiresAt)))
  });
}

function ownerProcessOf(owner: BindingOwner): ProcessIdentity | undefined {
  if (owner.clientPid === undefined || owner.clientStartedAt === undefined) {
    return undefined;
  }
  return { pid: owner.clientPid, startedAt: owner.clientStartedAt };
}
