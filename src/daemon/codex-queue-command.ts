/**
 * The production codex queue. The Codex executable the resolver finds runs `queue --thread <id> --message <text>`, with
 * the daemon's environment, no shell, a hidden window, no inherited output pipes and a timeout. The run is a seam, so
 * tests never start Codex.
 */
import { spawn } from "node:child_process";
import type { QueueListeningPort } from "../core/codex-queue-port.js";
import { CODEX_RESOLVER, type CodexResolverPort } from "./codex-resolver.js";

/** The longest one queue command may run before its delivery counts as failed. */
export const QUEUE_TIMEOUT_MS = 30_000;

/** Runs one executable with its arguments, and answers true only when it exits 0 within the timeout. */
export type QueueCommandRun = (
  file: string,
  args: readonly string[],
  timeoutMs: number
) => Promise<boolean>;

/**
 * The real run: spawn, which never uses a shell, with a hidden window and no stdio pipes. The output is ignored, so a
 * grandchild that outlives the command cannot hold the run open. The answer comes on the child's exit: true only for
 * exit code 0 without a signal. At the timeout the child is killed, and the answer waits for its exit, so it is false
 * and the child is gone when the promise settles.
 */
export const RUN_QUEUE_COMMAND: QueueCommandRun = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    const child = spawn(file, [...args], {
      windowsHide: true,
      stdio: "ignore"
    });
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve(!expired && code === 0 && signal === null);
    });
  });

/** The codex queue port: the executable the resolver finds, the queue command, and the daemon's environment. */
export function createCodexQueuePort(
  resolver: CodexResolverPort,
  run: QueueCommandRun
): QueueListeningPort {
  return {
    async deliver(workspaceRoot, nativeSessionId, text) {
      const resolution = await resolver.resolve({
        cwd: workspaceRoot,
        env: process.env,
        platform: process.platform,
        arch: process.arch
      });
      if (resolution.status !== "resolved") return false;
      const args = ["queue", "--thread", nativeSessionId, "--message", text];
      return run(resolution.nativePath, args, QUEUE_TIMEOUT_MS);
    }
  };
}

export const CODEX_QUEUE_PORT: QueueListeningPort = createCodexQueuePort(
  CODEX_RESOLVER,
  RUN_QUEUE_COMMAND
);
