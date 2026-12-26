/**
 * The turns the host has started and not ended, by the native session each one runs on. The host's own turn
 * notifications keep this map, and the daemon reads it as the busy fact of a hosted session (channelOf). A busy fact
 * never changes the session's reason or whether its remote copy is offered: it only says that a turn runs now.
 */
export type BusyTurns = Map<string, Set<string>>;

/** The turn notifications that start and end a turn, by method. */
export const TURN_NOTIFICATIONS: Readonly<Record<string, "started" | "ended">> =
  {
    "turn/started": "started",
    "turn/completed": "ended"
  };

/**
 * Applies one turn notification to the host state that keeps the busy turns, lazily created. A start marks the turn on
 * its session, and an end clears that turn. A notification with no session or no state changes nothing.
 */
export function markTurn(
  state: { busyTurns?: BusyTurns } | undefined,
  event: "started" | "ended",
  nativeSessionId: string | undefined,
  turnId: string
): void {
  if (state === undefined || nativeSessionId === undefined) return;
  const busy = (state.busyTurns ??= new Map());
  const turns = new Set(busy.get(nativeSessionId));
  if (event === "started") turns.add(turnId);
  if (event === "ended") turns.delete(turnId);
  if (turns.size > 0) {
    busy.set(nativeSessionId, turns);
    return;
  }
  busy.delete(nativeSessionId);
}

/** The channel of a native session on a host: its link, its subscription, and whether a turn of its own runs. */
export function channelOfState(
  state:
    | {
        link?: unknown;
        sessions: { has(id: string): boolean };
        busyTurns?: BusyTurns;
      }
    | undefined,
  nativeSessionId: string
): { linked: boolean; subscribed: boolean; busy?: boolean } {
  if (state === undefined) return { linked: false, subscribed: false };
  return {
    linked: state.link !== undefined,
    subscribed: state.sessions.has(nativeSessionId),
    busy: busyOn(state.busyTurns, nativeSessionId)
  };
}

/** True while at least one turn runs on the session. An absent map means no turn is known. */
export function busyOn(
  busy: BusyTurns | undefined,
  nativeSessionId: string
): boolean {
  return (busy?.get(nativeSessionId)?.size ?? 0) > 0;
}
