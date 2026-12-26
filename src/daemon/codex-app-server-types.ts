/** A JSON-RPC id, as the App Server or this client issued it. */
export type RpcId = number | string;

/** The only two answers mARC gives an approval. Never acceptForSession, never a persistent grant. */
export type ApprovalDecision = "accept" | "decline";

/** The approval methods mARC answers. */
export type ApprovalKind = "command" | "file_change" | "mcp_elicitation";

/** Why mARC answered an approval: the human, or the rules without them. */
export type ApprovalReason =
  | "answered"
  | "deadline"
  | "turn_ended"
  | "after_turn"
  | "callback_failed"
  | "malformed_request"
  | "accept_not_offered"
  | "elicitation_input_required"
  | "elicitation_mode_unsupported";

/**
 * What the human sees. It names fields and their types but never their values, and it carries no file
 * contents. Command text is truncated, and bearer tokens in it are redacted.
 */
export interface ApprovalSummary {
  kind: ApprovalKind;
  method: string;
  nativeId: RpcId;
  threadId: string | undefined;
  turnId: string | undefined;
  detail: Readonly<Record<string, unknown>>;
}

/**
 * Token counts of one breakdown. cachedInput is a subset of input and reasoning is a subset of output,
 * so neither is added to the other.
 */
export interface TokenTotals {
  input: number;
  cachedInput: number;
  output: number;
}

/** The latest running total of the thread, and the latest request, as the App Server reported them. */
export interface CodexUsage {
  total: TokenTotals;
  last: TokenTotals;
}

/** What the driver records for the caller: errors seen before the turn ended, and every approval answer. */
export type CodexDriverEvent =
  | { kind: "error"; message: string; willRetry: boolean }
  | {
      kind: "approval";
      method: string;
      nativeId: RpcId;
      decision: ApprovalDecision;
      reason: ApprovalReason;
    }
  | { kind: "approval_late_reply_ignored"; nativeId: RpcId }
  | { kind: "unhandled_server_request"; method: string; nativeId: RpcId }
  | {
      kind: "approval_left_to_client";
      method: string;
      nativeId: RpcId;
      reason: string;
    }
  | { kind: "auto_review_denied"; reviewId: string | undefined };

/** The outcome of a turn. Only completed is a success, and only turn/completed can produce it. */
export type CodexTurnOutcome =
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

export interface CodexTurnResult {
  outcome: CodexTurnOutcome;
  threadId: string | undefined;
  turnId: string | undefined;
  detail: string | undefined;
  /** The fixed, sanitized text the turn record keeps. Undefined when the failure has none. */
  record: string | undefined;
  /** The sanitized App Server text of a readiness refusal, for the daemon log only. Absent when there is none. */
  diagnostic?: string;
  usage: CodexUsage | undefined;
  /** The running total seen between the thread's open and turn/start. The baseline of a resumed turn. */
  startUsage: CodexUsage | undefined;
  events: CodexDriverEvent[];
}

/** Narrows an unknown JSON value to an object, or returns undefined. */
export function readRecord(
  value: unknown
): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

/** Narrows an unknown JSON value to a string, or returns undefined. */
export function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Narrows an unknown JSON value to a JSON-RPC id, or returns undefined. */
export function readId(value: unknown): RpcId | undefined {
  if (typeof value === "number" || typeof value === "string") return value;
  return undefined;
}

/** Narrows an unknown JSON value to a token count: a safe, non-negative integer. */
export function readCount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    return undefined;
  }
  if (value < 0) return undefined;
  return value;
}
