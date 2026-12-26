import { isHostedHandoff } from "../core/activation-supervision.js";
import type { FixedStage } from "../core/activation-stages.js";
import type {
  SlotFacts,
  SupervisionRecord,
  SupervisionVerdict
} from "../core/activation-supervision-types.js";
import type { CardRef } from "./supervision-start.js";

/** What the pass knows about one judged pair, enough to decide whether it is a hosted delivery candidate. */
export type HostedJudgment = {
  verdict: SupervisionVerdict;
  /** The slot facts the verdict was judged on. Only a judged slot table has them. */
  slot: SlotFacts | undefined;
  existing: SupervisionRecord | undefined;
  /** True when the reservation granted the mention. A held or refused mention is never delivered. */
  granted: boolean;
  messageId: string;
  messageAt: string;
  recipient: string;
  floor: string | undefined;
  /** The stage and the time-to-live the pass judged the pair with, so a refused start can wait with them. */
  stage: FixedStage;
  ttlMinutes: number;
};

/** A pair the hosted start may deliver, with the stage and the time-to-live the pass judged it with. */
export type HostedCard = CardRef & { stage: FixedStage; ttlMinutes: number };

/**
 * The pairs the hosted start may deliver: a daemon listener answers for the slot (a hosted Codex session on the
 * daemon's channel, or a TUI open without remote that the codex queue reaches), the slot table answers listening
 * without a settled card, and the mention was granted. A pending card is handed over,
 * not superseded, so the pass writes nothing for it. The service starts these pairs through the hosted queue step.
 */
export function hostedCardsOf(judgment: HostedJudgment): HostedCard[] {
  if (!isHostedCandidate(judgment)) return [];
  return [
    {
      messageId: judgment.messageId,
      recipient: judgment.recipient,
      stage: judgment.stage,
      ttlMinutes: judgment.ttlMinutes
    }
  ];
}

function isHostedCandidate(judgment: HostedJudgment): boolean {
  if (judgment.verdict.action !== "none") return false;
  if (judgment.verdict.reason !== "listening") return false;
  return isHostedHandoff(judgment);
}
