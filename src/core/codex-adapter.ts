/**
 * The Codex adapter. Codex runs a turn as an App Server thread over stdio, not as a headless process, so
 * its adapter names the prompt and the failure of a thread's ending; the executor owns the process and
 * the protocol. Nothing here starts a process or does I/O.
 */

import type { FailureReason, HeadlessPromptInput } from "./client-adapters.js";
import { CONTINUE_PROMPT, supervisedTurnPrompt } from "./turn-prompt.js";

/** The outcomes an App Server turn can end with, as the executor reports them. */
export type AppServerOutcome =
  | "completed"
  | "failed"
  | "interrupted"
  | "unknown_status"
  | "transport_closed"
  | "initialize_failed"
  | "thread_open_failed"
  | "active_writer"
  | "thread_id_not_recorded"
  | "turn_start_failed"
  | "capability_missing"
  | "trust_untrusted"
  | "trust_absent"
  | "trust_unreadable"
  | "required_mcp_failed";

/** How an App Server turn ended, with what the executor knows about its thread and its deadline. */
export type AppServerEnding = {
  outcome: AppServerOutcome;
  /** resume opens the thread the binding already records; new starts one. */
  mode: "new" | "resume";
  /** The executor stopped the process at the deadline, so the ending is a timeout, not a crash. */
  timedOut: boolean;
};

export interface AppServerAdapter {
  readonly kind: "app_server";
  readonly client: "codex";
  prompt(input: HeadlessPromptInput): string;
  continuePrompt(): string;
  failureReason(ending: AppServerEnding): FailureReason | undefined;
}

/** A failure the mARC deadline caused is a timeout. An opened thread that does not exist is a missing session. */
const REASON_BY_OUTCOME: Partial<Record<AppServerOutcome, FailureReason>> = {
  transport_closed: "crashed",
  active_writer: "active_writer",
  capability_missing: "codex_capability_missing",
  trust_untrusted: "codex_workspace_untrusted",
  trust_absent: "codex_workspace_not_approved",
  trust_unreadable: "error",
  required_mcp_failed: "codex_required_mcp_failed"
};

/**
 * The first matching rule names the failure. Completed is the only success. A stop at the deadline is a
 * timeout whether the thread reported it or the process was killed; a thread that cannot be resumed is a
 * missing session, and any other unknown ending is an error, never a guess.
 */
export function codexFailureReason(
  ending: AppServerEnding
): FailureReason | undefined {
  if (ending.outcome === "completed") return undefined;
  if (ending.timedOut && isStoppedAtDeadline(ending.outcome)) return "timeout";
  if (ending.outcome === "thread_open_failed" && ending.mode === "resume") {
    return "session_not_found";
  }
  return REASON_BY_OUTCOME[ending.outcome] ?? "error";
}

function isStoppedAtDeadline(outcome: AppServerOutcome): boolean {
  return outcome === "interrupted" || outcome === "transport_closed";
}

export const codexAppServerAdapter: AppServerAdapter = {
  kind: "app_server",
  client: "codex",
  prompt: supervisedTurnPrompt,
  continuePrompt: () => CONTINUE_PROMPT,
  failureReason: codexFailureReason
};
