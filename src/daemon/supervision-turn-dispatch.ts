import type { SupervisionRecord } from "../core/activation-supervision-types.js";

/** The kinds of supervised turn: a delivery to a hosted Codex session, or a turn of a client process. */
export type TurnKind = "hosted" | "process";

/** A card whose turn is marked hosted at its start is a hosted turn. Every other turn is a process turn. */
export function turnKindOf(record: SupervisionRecord): TurnKind {
  if (record.turn?.hosted === true) return "hosted";
  return "process";
}

/** Sends a call to the route of its turn's kind, from the dispatch table the runner builds. */
export function dispatchTurn<Call extends { record: SupervisionRecord }>(
  routes: Record<TurnKind, (call: Call) => Promise<void>>,
  call: Call
): Promise<void> {
  return routes[turnKindOf(call.record)](call);
}
