import * as React from "react";
import type { ActionPhase } from "./thread-activation-sync.js";
import {
  failureLinesOf,
  type ServerFailure
} from "./thread-activation-failures.js";
import type { ActivationSupervisionCard, Translate } from "./types.js";

/** The action in flight for the thread: the card it names and how far it is. Both are absent when idle. */
export type ThreadPending = {
  actionKey?: string;
  phase?: ActionPhase;
  failure?: ServerFailure;
};

/**
 * The note on the card being sent: "Sending…" until the daemon answers and a read confirms it, then
 * "Refreshing the status…" while a failed read is retried. While a read keeps failing, its line stays
 * beside it. The action's own failure is in the footer. It shows only on the card that acted.
 */
export function ActingNote({
  pending,
  actionKey,
  t
}: {
  pending?: ThreadPending;
  actionKey: string;
  t: Translate;
}) {
  if (pending?.actionKey !== actionKey) return null;
  const lines =
    pending.phase === "retrying" && pending.failure
      ? failureLinesOf(pending.failure, t)
      : [];
  const note =
    pending.phase === "retrying" ? t("Refreshing the status…") : t("Sending…");
  return (
    <>
      <span className="activation-note">{note}</span>
      {lines.map((line, index) => (
        <span className="activation-note" key={index}>
          {line}
        </span>
      ))}
    </>
  );
}

/** The key of a card: the message and its recipient name the card for the daemon, so every action on it shares one key. */
export function cardKeyOf(card: ActivationSupervisionCard): string {
  return `card:${card.messageId}:${card.recipient}`;
}

/** The key of one open permission request, whatever its decision. */
export function permissionKeyOf(requestId: string): string {
  return `permission:${requestId}`;
}
