/**
 * The reconciliation of a hosted Codex card that was starting when the daemon went away. Its message may or may
 * not have reached the host, so the card fails as delivery_uncertain: nothing is sent again, and the binding the
 * card holds stays as it is. A hosted run this daemon still holds is never decided here, because the pass leaves
 * every live card alone.
 */

import { transitionRecord } from "../core/activation-supervision-records.js";
import type { SupervisionRecord } from "../core/activation-supervision-types.js";
import { withCard } from "./supervision-restart.js";
import type { SupervisionRunner } from "./supervision-runner.js";
import type { ThreadFile } from "./thread-store.js";

/** A hosted card whose run this daemon does not hold. A process card is never hosted, so it is not one. */
export function isUncertainHosted(
  runner: SupervisionRunner,
  card: SupervisionRecord & { runId: string }
): boolean {
  if (card.turn?.hosted !== true) return false;
  return runner.isLive?.(card.runId) !== true;
}

/**
 * Ends a hosted starting card as delivery_uncertain. Only the card moves and is written: the binding is not
 * released, and no message is delivered. Undefined when the card cannot move to failed.
 */
export function endedUncertainHosted(
  file: ThreadFile,
  card: SupervisionRecord
): ThreadFile | undefined {
  const failed = transitionRecord(card, "failed", {
    reason: "delivery_uncertain"
  });
  if (failed === undefined) return undefined;
  return withCard(file, failed);
}
