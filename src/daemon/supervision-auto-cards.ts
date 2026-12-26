import type { SupervisionState } from "../core/activation-supervision-types.js";
import { isApprovedAt } from "./activation-activity.js";
import type { ThreadActivity } from "./activation-file.js";
import type { QueueFacts } from "./activation-queue-facts.js";
import type { CardRef } from "./supervision-start.js";

/** The awaiting cards whose architect holds an approval under the revision in force. */
export function autoCardsOf(
  state: SupervisionState,
  activation: ThreadActivity | undefined,
  revision: string | undefined
): CardRef[] {
  return state.records
    .filter(
      (record) =>
        record.status === "awaiting_confirmation" &&
        isApprovedAt(activation, record.recipient, revision)
    )
    .map((record) => ({
      messageId: record.messageId,
      recipient: record.recipient
    }));
}

/** The revision of a policy that is ready. A policy that is not ready has none, so no approval counts. */
export function revisionOf(facts: QueueFacts): string | undefined {
  return facts.policy.status === "ready"
    ? facts.policy.policy.revision
    : undefined;
}
