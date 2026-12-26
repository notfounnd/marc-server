import { withApproval } from "./activation-activity.js";
import type { ActivationApproval, ThreadActivity } from "./activation-file.js";
import type {
  SupervisionRecord,
  SupervisionTurn
} from "../core/activation-supervision-types.js";

/**
 * The actions that start a turn from a card. Approve starts an awaiting card and records the human's
 * approval of its architect; retry and continue restart a failed one; auto starts an awaiting card of an
 * architect the human already approved in this thread; hosted delivers an awaiting card to a hosted Codex
 * session. Only approve, retry and continue are routes.
 */
export type StartAction = "approve" | "retry" | "continue" | "auto" | "hosted";

/** The actions the queue start writes for a card with a posse and a reservation. The hosted delivery has its own queue step. */
export type RouteAction = Exclude<StartAction, "hosted">;

/**
 * The refusal reason of a start rule, or undefined when the card may start. `approved` says whether the
 * card's architect holds a valid approval in this thread; only the auto rule reads it.
 */
type StartRule = (
  record: SupervisionRecord,
  cap: number,
  approved: boolean
) => string | undefined;

export const START_RULES: Record<StartAction, StartRule> = {
  approve: (record) =>
    record.status === "awaiting_confirmation" ? undefined : "not_awaiting",
  retry: (record, cap) =>
    failedRefusal(
      record,
      cap,
      (reason) => reason !== "revoked",
      "not_retryable"
    ),
  continue: (record, cap) =>
    failedRefusal(
      record,
      cap,
      (reason) => reason === "timeout",
      "not_continuable"
    ),
  auto: (record, _cap, approved) => autoRefusal(record, approved),
  hosted: (record) => hostedRefusal(record)
};

/** An automatic start needs an awaiting card and the architect's approval. A failed card is never restarted here. */
function autoRefusal(
  record: SupervisionRecord,
  approved: boolean
): string | undefined {
  if (record.status !== "awaiting_confirmation") return "not_awaiting";
  if (!approved) return "not_approved";
  return undefined;
}

/**
 * A hosted delivery needs an awaiting card, which the pass builds in memory for a pair that has no card yet.
 * It needs no architect approval: the policy, its authorization in the ledger and the time limit decide.
 */
function hostedRefusal(record: SupervisionRecord): string | undefined {
  return record.status === "awaiting_confirmation" ? undefined : "not_awaiting";
}

function failedRefusal(
  record: SupervisionRecord,
  cap: number,
  accepts: (reason: string | undefined) => boolean,
  refusal: string
): string | undefined {
  if (record.status !== "failed" || !accepts(record.reason)) return refusal;
  if (record.attempt >= cap) return "attempts_exhausted";
  return undefined;
}

/**
 * The refusal reason an action gets from its card, or undefined when the card may start now. The card view
 * reads the same function, so the Retry and Continue it offers are the ones the start accepts.
 */
export function startRefusalOf(
  action: StartAction,
  record: SupervisionRecord,
  cap: number,
  approved: boolean = false
): string | undefined {
  return START_RULES[action](record, cap, approved);
}

/**
 * The card the slot table judges. Approve and auto judge the card as it is. Retry and continue judge a
 * waiting copy of the failed card, so the same table decides whether the slot is free and the mention granted.
 */
export const JUDGED_VIEW: Record<
  StartAction,
  (record: SupervisionRecord) => SupervisionRecord
> = {
  approve: (record) => record,
  retry: asWaiting,
  continue: asWaiting,
  auto: (record) => record,
  hosted: (record) => record
};

/** The activation an action leaves behind. Only an Approve records the approval; the other actions keep the activation. */
export const ACTIVATION_AFTER: Record<
  StartAction,
  (
    activation: ThreadActivity | undefined,
    approval: ActivationApproval
  ) => ThreadActivity | undefined
> = {
  approve: (activation, approval) =>
    activation && withApproval(activation, approval),
  retry: (activation) => activation,
  continue: (activation) => activation,
  auto: (activation) => activation,
  hosted: (activation) => activation
};

/** The mark a turn carries. Only a turn the daemon starts without a card is marked automatic; a hosted delivery is marked hosted. */
export const TURN_MARK: Record<
  StartAction,
  Pick<SupervisionTurn, "auto" | "hosted">
> = {
  approve: {},
  retry: {},
  continue: {},
  auto: { auto: true },
  hosted: { hosted: true }
};

/** The mark of a daemon delivery by its route: the App Server for a hosted session, and the codex queue for a TUI. */
export const DELIVERY_MARK: Record<
  "hosted" | "queue",
  Pick<SupervisionTurn, "hosted" | "queue">
> = {
  hosted: { hosted: true },
  queue: { hosted: true, queue: true }
};

function asWaiting(record: SupervisionRecord): SupervisionRecord {
  return { ...record, status: "waiting" };
}
