/**
 * The codex queue of a TUI open without remote. The daemon hands a granted mention to that session with the Codex
 * CLI's own `queue` command. A queued text enters an idle session at once, or after the running task, so a busy
 * session is no reason to wait. The port is a seam: tests inject a fake, and production runs the resolved executable.
 */
export const QUEUE_REASON = {
  unavailable: "queue_unavailable"
} as const;

/**
 * The port's answer for one text: true when the command exited with 0 within its timeout, and false otherwise.
 * It never throws; a refusal, a timeout or a missing executable all answer false.
 */
export type QueueListeningPort = {
  deliver(
    workspaceRoot: string,
    nativeSessionId: string,
    text: string
  ): Promise<boolean>;
};
