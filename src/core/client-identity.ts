/**
 * The native client that owns a session. Claude Code names its session in the environment, and Codex
 * names its thread in the `_meta` of each MCP call. A payload without a client field is the legacy
 * Claude Code format, so processes that predate the field keep working.
 */
export type ClientName = "claude-code" | "codex";

/** A client field as read from a payload: a known client, or "invalid" when the value names none. */
export type ClientField = ClientName | "invalid";

/**
 * The lifetime of an identified lease, in milliseconds. A Codex lease expires this long after the last
 * identified call of its session. The heartbeat of a Claude Code session renews its lease within the
 * same window, so the old behaviour keeps its timing.
 */
export const IDENTIFIED_LEASE_TTL_MS = 45_000;

export function isClientName(value: unknown): value is ClientName {
  return value === "claude-code" || value === "codex";
}

/** Absent means the legacy Claude Code format; any value that names no client is invalid. */
export function clientFieldOf(value: unknown): ClientField {
  if (value === undefined) return "claude-code";
  if (isClientName(value)) return value;
  return "invalid";
}
