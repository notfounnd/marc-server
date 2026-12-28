import {
  linkStartText,
  type NearestClaude,
  type Ordering
} from "../core/client-ancestor.js";
import {
  OS_CLIENT_CHAIN,
  orderingOf,
  type ChainPort
} from "../core/client-chain-os.js";
import { readNearestClaude } from "../core/client-nearest.js";
import type { OriginWire } from "../core/client-origin-wire.js";
import { ANCESTOR_LEVELS } from "../core/process-table.js";

/**
 * What this MCP process knows of its Claude client: not read yet, read without a decision, captured, or proven lost.
 * Only `captured` is latched to a process; `unavailable` is retried by the next use, and `lost` ends the process's claim.
 */
export type OriginState =
  | { state: "pending" }
  | { state: "unavailable"; reason: string }
  | { state: "captured"; pid: number; start: string }
  | { state: "lost" };

/** The next state after one reading, and the origin that one use sends to the daemon. */
export type OriginStep = { state: OriginState; wire: OriginWire };

const LOST: OriginStep = { state: { state: "lost" }, wire: { state: "lost" } };

/**
 * Applies one reading of the nearest Claude. The first Claude captures a pending or unavailable origin. A captured origin
 * is never replaced: another Claude, or no Claude in a readable tree, is lost, and lost stays lost until the process
 * ends. An undecidable reading refuses only the use that made it and never latches, so a captured origin stays captured.
 */
export function stepOrigin(
  state: OriginState,
  nearest: NearestClaude
): OriginStep {
  if (state.state === "lost") return LOST;
  if (nearest.status === "none") return LOST;
  if (nearest.status === "undecidable") {
    return undecidedStep(state, nearest.reason);
  }
  return foundStep(state, nearest.pid, linkStartText(nearest.start));
}

function foundStep(state: OriginState, pid: number, start: string): OriginStep {
  if (state.state !== "captured") return capturedStep(pid, start);
  if (state.pid === pid && state.start === start)
    return capturedStep(pid, start);
  return LOST;
}

function capturedStep(pid: number, start: string): OriginStep {
  return {
    state: { state: "captured", pid, start },
    wire: { state: "captured", pid, start }
  };
}

function undecidedStep(state: OriginState, reason: string): OriginStep {
  const wire: OriginWire = { state: "unavailable", reason };
  if (state.state === "captured") return { state, wire };
  return { state: { state: "unavailable", reason }, wire };
}

/** The origin of this MCP process, shared by its calls. Tests build one with their own chain port. */
export type ClientOrigin = {
  /** Starts the first read in the background. It never throws and never delays the caller. */
  capture(): void;
  /** Reads the nearest Claude now, applies the reading, and returns the origin for this one use. */
  use(): Promise<OriginWire>;
};

export type ClientOriginDeps = {
  pid: number;
  chain: ChainPort;
  ordering: Ordering;
  levels: number;
};

/**
 * Creates the origin of one MCP process. Uses run one after another, so a later reading never lands before an earlier
 * one, and each use reads the tree again: a captured origin is confirmed or refused by that read.
 */
export function createClientOrigin(deps: ClientOriginDeps): ClientOrigin {
  let state: OriginState = { state: "pending" };
  let queue: Promise<unknown> = Promise.resolve();

  function use(): Promise<OriginWire> {
    const step = queue.then(async () => {
      const nearest = await readNearestClaude(
        deps.pid,
        deps.chain,
        deps.ordering,
        deps.levels
      );
      const next = stepOrigin(state, nearest);
      state = next.state;
      return next.wire;
    });
    queue = step.catch(() => undefined);
    return step;
  }

  return {
    capture: () => {
      void use().catch(() => undefined);
    },
    use
  };
}

/** The origin of an MCP process on this machine: its chain is read with the operating system's reader. */
export function osClientOrigin(pid: number): ClientOrigin {
  return createClientOrigin({
    pid,
    chain: OS_CLIENT_CHAIN,
    ordering: orderingOf(process.platform),
    levels: ANCESTOR_LEVELS
  });
}
