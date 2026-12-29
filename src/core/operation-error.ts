/**
 * The closed set of refusals a tool can explain to its caller. Each code is an expected outcome of a
 * request, not a fault: the caller can change the request, wait, or read the thread before retrying.
 */
export type OperationErrorCode =
  | "message_rejected"
  | "thread_not_found"
  | "invalid_thread_id"
  | "artifact_name_invalid"
  | "agent_not_found"
  | "agent_profile_invalid"
  | "write_lock_timeout"
  | "memory_busy"
  | "memory_not_prepared"
  | "memory_rebuild_required"
  | "message_not_written"
  | "message_write_uncertain"
  | "daemon_not_configured";

/**
 * Safe fields only: a rule name, a count, a limit, a stage, a logical resource kind. Never a file path,
 * a lock path, a message body, a token, or raw exception text.
 */
export type OperationErrorDetails = Record<string, string | number>;

/**
 * A refusal the MCP layer answers with its code, message and details. Any other error stays an
 * `internal_error` with no detail, so a message here must already be safe to show.
 */
export class OperationError extends Error {
  constructor(
    readonly code: OperationErrorCode,
    message: string,
    readonly details?: OperationErrorDetails
  ) {
    super(message);
    this.name = "OperationError";
  }
}
