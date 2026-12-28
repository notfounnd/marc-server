import {
  linkStartText,
  nearestClaudeOf,
  type ChainReading,
  type NearestClaude,
  type Ordering
} from "./client-ancestor.js";
import type { ChainPort } from "./client-chain-os.js";
import type { OriginWire } from "./client-origin-wire.js";

/** The nearest Claude above a pid, read through a chain port. A port that throws reads as unavailable. */
export async function readNearestClaude(
  pid: number,
  chain: ChainPort,
  ordering: Ordering,
  levels: number
): Promise<NearestClaude> {
  const read = await readChainSafely(chain, pid);
  return nearestClaudeOf({ pid, read, ordering, levels });
}

async function readChainSafely(
  chain: ChainPort,
  pid: number
): Promise<ChainReading> {
  try {
    return await chain(pid);
  } catch {
    return { status: "unavailable", reason: "command_failed" };
  }
}

/**
 * The start of a turn's own process, as text, when its chain link 0 is that process and it is Claude. Undefined when the
 * link is not Claude or the chain cannot be read, so the turn then has no recorded start.
 */
export async function claudeStartTextOf(
  pid: number,
  chain: ChainPort
): Promise<string | undefined> {
  const read = await readChainSafely(chain, pid);
  if (read.status !== "available") return undefined;
  const own = read.links[0];
  if (own === undefined || own.pid !== pid || own.kind !== "claude")
    return undefined;
  if (own.start === undefined) return undefined;
  return linkStartText(own.start);
}

/** True when the nearest Claude is the process the origin names, with the same start text. */
export function isOriginOf(
  nearest: NearestClaude,
  origin: Extract<OriginWire, { state: "captured" }>
): boolean {
  if (nearest.status !== "found") return false;
  return (
    nearest.pid === origin.pid && linkStartText(nearest.start) === origin.start
  );
}
