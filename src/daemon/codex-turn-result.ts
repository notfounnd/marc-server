/**
 * The result of one App Server turn, as the card records it: the failure the adapter names, the declined
 * approvals, and the tokens of the turn from the thread's running total. Dollars are never part of it.
 */

import type { SupervisionOutcome } from "../core/activation-supervision-types.js";
import type {
  AppServerAdapter,
  AppServerEnding
} from "../core/codex-adapter.js";
import type { TokenTotalsRecord } from "../core/session-slots.js";
import type {
  TurnEnding,
  TurnResult
} from "../core/supervision-turn-outcome.js";
import type { CodexTurnResult, TokenTotals } from "./codex-app-server-types.js";
import { tokenDeltaOf } from "./codex-app-server-usage.js";
import type { ActiveRun } from "./supervision-turn-helpers.js";
import type { LaunchPlan } from "./supervision-turn-steps.js";

const ZERO_TOTALS: TokenTotals = { input: 0, cachedInput: 0, output: 0 };

/** The end of a turn's result: the reason the adapter names, the declines, and the tokens of the turn. */
export function turnResultOf(
  result: CodexTurnResult,
  active: ActiveRun,
  plan: LaunchPlan,
  adapter: AppServerAdapter
): TurnResult {
  const reason = adapter.failureReason(endingOf(result, plan, active));
  const ending: TurnEnding =
    reason === undefined ? { status: "done" } : { status: "failed", reason };
  const outcome: SupervisionOutcome = {
    denials: declinedOf(result),
    ...failureOf(reason),
    ...recordTextOf(result, reason),
    ...tokensOf(result, plan)
  };
  return {
    ending,
    outcome,
    lastTokenTotal: result.usage?.total
  };
}

function endingOf(
  result: CodexTurnResult,
  plan: LaunchPlan,
  active: ActiveRun
): AppServerEnding {
  return {
    outcome: result.outcome,
    mode: plan.mode,
    timedOut: active.timedOut
  };
}

function failureOf(reason: string | undefined): { failure?: string } {
  if (reason === undefined) return {};
  return { failure: reason };
}

/** The fixed refusal text of a failed turn, when the gate gave one. Raw server text never reaches the record. */
function recordTextOf(
  result: CodexTurnResult,
  reason: string | undefined
): { detail?: string } {
  if (reason === undefined || result.record === undefined) return {};
  return { detail: result.record };
}

/**
 * The turn's tokens: the delta of the thread's running total from its baseline. A turn that never started ran no
 * tokens of its own, so it shows none, even when a total came before it. A new thread starts from zero. A turn that
 * reported no total, or a total that went down, has no delta, so its tokens are unknown.
 */
function tokensOf(
  result: CodexTurnResult,
  plan: LaunchPlan
): { tokens?: TokenTotalsRecord } {
  if (result.turnId === undefined || result.usage === undefined) return {};
  const delta = tokenDeltaOf(baselineOf(result, plan), result.usage.total);
  if (delta === undefined) return {};
  return { tokens: delta };
}

/**
 * The baseline of a resumed turn is the total seen before its turn/start, because the TUI may have spent tokens on this
 * thread since the daemon's last turn. The total the daemon recorded is only the fallback, for a run that saw none.
 */
function baselineOf(
  result: CodexTurnResult,
  plan: LaunchPlan
): TokenTotals | undefined {
  if (plan.mode === "new") return ZERO_TOTALS;
  return result.startUsage?.total ?? plan.lastTokenTotal;
}

function declinedOf(result: CodexTurnResult): number {
  return result.events.filter(
    (event) => event.kind === "approval" && event.decision === "decline"
  ).length;
}
