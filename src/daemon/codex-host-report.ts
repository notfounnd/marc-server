/**
 * Reports a host fault to the daemon log. The detached daemon's standard error is that log, so a failure written here is
 * visible to the operator, where a swallowed rejection would not be.
 */
export function reportHostFault(message: string): void {
  process.stderr.write(`[mARC] codex host: ${message}\n`);
}

/** The text of an error for a fault message, whatever the rejected value was. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The rejection of the stop hook, which the registry does not await, so it is reported here. */
export function reportStopFault(error: unknown): void {
  reportHostFault(`stop hook failed: ${errorText(error)}`);
}
