import {
  openGrantOf,
  reservationKey
} from "./activation-reservation-records.js";
import type { ReservationRecord } from "./activation-reservation-types.js";
import type { ChatMessage } from "./types.js";

/**
 * True when the recipient posted after the mention and that post answers this mention. A post answers the mention
 * that the records name for it. Before the confirm, a post answers the grant its author's stamp takes at post time.
 * A post that no record ties to a grant is a hand reply, and it counts as a reply, as it always did.
 */
export function repliedAfter(
  messages: readonly ChatMessage[],
  mention: ChatMessage,
  recipient: string,
  reservations: readonly ReservationRecord[]
): boolean {
  const mentioned = Date.parse(mention.timestamp);
  const own = reservationKey({ messageId: mention.id, recipient });
  return messages.some(
    (message) =>
      message.agentId === recipient &&
      Date.parse(message.timestamp) > mentioned &&
      answersMention(message, own, reservations)
  );
}

/**
 * The mention a post answers, judged in three steps: a record that names the post decides; otherwise the grant that
 * the author's stamp would take at the post's time decides; otherwise the post is a hand reply and answers the mention.
 */
function answersMention(
  post: ChatMessage,
  own: string,
  reservations: readonly ReservationRecord[]
): boolean {
  const named = reservations.find((record) => record.answeredBy === post.id);
  if (named !== undefined) return reservationKey(named) === own;
  const stamped = openGrantOf(reservations, post.agentId, post.timestamp);
  if (stamped !== undefined) return reservationKey(stamped) === own;
  return true;
}
