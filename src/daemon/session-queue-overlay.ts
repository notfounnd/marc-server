/**
 * The session view's reading of a TUI open without remote that the codex queue reaches. The probe keeps the proofs that
 * supervision and Copy read. The view shows such a session as listening, with parity to listening_hosted, and keeps its
 * busy state from the probe. The judgment still reads queueListening directly, so this overlay never reaches it.
 * A hosted reason is never replaced: hosted wins, as in the delivery route, so the view keeps listening_hosted.
 */
import { turnRunningOf } from "../core/codex-queue-listening.js";
import { HOSTED_LIVE_REASONS } from "../core/session-state-codex.js";
import type { SessionBinding, SlotState } from "../core/session-slots.js";
import type { WorkspaceInfo } from "../core/types.js";
import { queueListeningFor } from "./listener-queue.js";
import type { SessionPresence } from "./presence.js";

/**
 * The reason a session shows while the codex queue listens for it. It is not the listener refusal `queue_listening`,
 * which the listener calls answer with.
 */
export const LISTENING_QUEUE_REASON = "listening_queue";

/** The probe states the overlay may replace: the states the supervision counts as listening. */
const OVERLAID_STATES: ReadonlySet<string> = new Set(["online", "unknown"]);

/**
 * The state the view shows. It is the probe, unless the codex queue listens for the slot: then it is online with the queue
 * reason and listening set, and the probe's other details, busy included, stay as they are.
 */
export async function queueOverlayOf(
  presence: SessionPresence,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined,
  probe: SlotState
): Promise<SlotState> {
  if (!OVERLAID_STATES.has(probe.state)) return probe;
  if (HOSTED_LIVE_REASONS.has(probe.details.reason)) return probe;
  const listens = await queueListeningFor(
    presence,
    workspace,
    binding,
    turnRunningOf(probe)
  );
  if (!listens) return probe;
  return {
    ...probe,
    state: "online",
    details: {
      ...probe.details,
      reason: LISTENING_QUEUE_REASON,
      listening: true
    }
  };
}
