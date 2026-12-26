/**
 * The delivery state of a shared host: the queued messages of each hosted session, and the turn events that move them.
 * It is pure state over the host's sessions and links; the controller owns the link, the ledger and the requests.
 */
import type { HostSession } from "../core/codex-host-record.js";
import type { HostStartInfo } from "./codex-host-entry.js";
import type { HostLink } from "./codex-host-link.js";

/**
 * A delivery is one queued entry, keyed by its run. It is accepted when the App Server takes it, and it is completed
 * only when the turn that carried it ends. The two states are kept apart, so an accepted entry is never read as done.
 */
export type Delivery = {
  nativeSessionId: string;
  state: "accepted" | "started" | "completed";
  turnId?: string;
  /** The id the App Server gave the entry in its queue add answer: mARC asks for the entry by this id to start it. */
  queuedSubmissionId?: string;
};

export type HostState = {
  info: HostStartInfo;
  /** The sessions the host keeps, by native id. Each keeps its mARC thread id for the claim on a new generation. */
  sessions: Map<string, HostSession>;
  link?: HostLink;
  linking?: Promise<HostLink | undefined>;
  deliveries: Map<string, Delivery>;
  /** The turns started and not ended, by native session: the busy fact of each hosted session. */
  busyTurns?: Map<string, Set<string>>;
};

/** Moves the deliveries of one thread with a turn event. The oldest accepted entry is the one a new turn carries. */
/** Marks the oldest accepted delivery of a thread as started, by the turn that began for it. */
function markStarted(
  state: HostState,
  turnId: string,
  nativeSessionId: string | undefined
): void {
  if (nativeSessionId === undefined) return;
  const next = [...state.deliveries.values()].find(
    (delivery) =>
      delivery.nativeSessionId === nativeSessionId &&
      delivery.state === "accepted"
  );
  if (next === undefined) return;
  next.state = "started";
  next.turnId = turnId;
}

/** Marks the delivery whose turn ended as completed. */
function markCompleted(state: HostState, turnId: string): void {
  const done = [...state.deliveries.values()].find(
    (delivery) => delivery.turnId === turnId
  );
  if (done === undefined) return;
  done.state = "completed";
}

/** Each turn event moves the deliveries it concerns. A method with no row moves nothing. */
const DELIVERY_EVENTS: Readonly<
  Record<
    string,
    (state: HostState, turnId: string, threadId: string | undefined) => void
  >
> = {
  "turn/started": (state, turnId, threadId) =>
    markStarted(state, turnId, threadId),
  "turn/completed": (state, turnId) => markCompleted(state, turnId)
};

export function advanceDeliveries(
  state: HostState,
  method: string,
  turnId: string,
  nativeSessionId: string | undefined
): void {
  DELIVERY_EVENTS[method]?.(state, turnId, nativeSessionId);
}
