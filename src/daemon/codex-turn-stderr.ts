/**
 * The stderr of a turn's App Server, read for as long as the process runs, so its pipe never fills and blocks the
 * process. The daemon keeps only the last characters, which hold a failure, and writes them to the daemon log when the
 * turn fails. The card keeps its reason only.
 */
import type { ChildProcess } from "node:child_process";
import { sanitizeDiagnostic } from "./codex-diagnostic-text.js";
import type { TurnResult } from "../core/supervision-turn-outcome.js";

/** The characters of stderr that a failed turn keeps: the last ones. */
export const STDERR_TAIL_LIMIT = 4000;

/** The bounded tail of one stream. Each chunk trims the kept text from the front, so memory stays bounded. */
export class StderrTail {
  private raw = "";

  add(chunk: string): void {
    const joined = this.raw + chunk;
    this.raw =
      joined.length > STDERR_TAIL_LIMIT
        ? joined.slice(-STDERR_TAIL_LIMIT)
        : joined;
  }

  text(): string {
    return sanitizeDiagnostic(this.raw, STDERR_TAIL_LIMIT);
  }
}

/** Starts reading the child's stderr at once. A child that writes more than a pipe holds keeps running. */
export function stderrTailOf(child: ChildProcess): StderrTail {
  const tail = new StderrTail();
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => tail.add(chunk));
  return tail;
}

/** The diagnostic parts of a failed turn that the daemon log keeps beside its reason. An absent part is not written. */
export type TurnDiagnostics = { mcp?: string; stderr?: string };

/**
 * Writes the diagnostics of a failed turn to the daemon log, the detached daemon's standard error. A turn that ended
 * well writes nothing. Each line carries the run id, so an operator finds one turn by its id.
 */
export function reportFailedTurn(
  runId: string,
  turn: TurnResult,
  parts: TurnDiagnostics
): void {
  if (turn.ending.status === "done") return;
  const lines = [
    `[mARC] codex turn ${runId} failed: ${turn.ending.reason}`,
    ...labelledOf(runId, "mcp-marc", parts.mcp),
    ...labelledOf(runId, "stderr tail", parts.stderr)
  ];
  process.stderr.write(`${lines.join("\n")}\n`);
}

function labelledOf(
  runId: string,
  label: string,
  text: string | undefined
): string[] {
  if (text === undefined || text.length === 0) return [];
  return [`[mARC] codex turn ${runId} ${label}: ${text}`];
}
