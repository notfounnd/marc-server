import type { ClientKind } from "./client-kind.js";

/**
 * The start instant of one process. On Windows it is epoch milliseconds, which orders a parent before its child. On
 * Linux it is an opaque token (boot id and clock ticks), and on macOS the lstart text: those are compared only for
 * equality, never converted to a time, because a clock adjustment moves the boot time.
 */
export type LinkStart =
  | { kind: "epoch"; ms: number }
  | { kind: "token"; token: string };

/** One process of a chain, from the MCP process upward: its ids, its start instant when the reader gave one, its kind. */
export type ChainLink = {
  pid: number;
  ppid: number;
  start: LinkStart | undefined;
  kind: ClientKind;
};

/**
 * How a reading stopped: at a root (ppid 0), at a parent that is gone (Windows keeps the stale ppid of an exited
 * parent), at a parent that could not be read, or at the level limit. Only the first two prove that no parent exists.
 */
export type ChainEnd = "root" | "gone" | "unreadable" | "limit";

/** The chain as it was read, or the reason it could not be read. */
export type ChainReading =
  | { status: "available"; links: ChainLink[]; end: ChainEnd }
  | { status: "unavailable"; reason: string };

/**
 * The ordering rule of a platform. `start_strict` (Windows) requires each parent to start strictly before its child,
 * in milliseconds. `reparented` (Linux, macOS) has no start ordering: an orphan is reparented at once, so the parent
 * of a live process is always alive.
 */
export type Ordering = "start_strict" | "reparented";

export type UndecidableReason =
  | "chain_unavailable"
  | "no_mcp_link"
  | "chain_broken"
  | "start_missing"
  | "start_tie"
  | "kind_unknown"
  | "link_unreadable"
  | "limit_reached";

/** The nearest Claude above the MCP process, found, absent (none), or not decidable. */
export type NearestClaude =
  | { status: "found"; pid: number; start: LinkStart }
  | { status: "none"; reason: "chain_end" | "parent_gone" }
  | { status: "undecidable"; reason: UndecidableReason };

export type ClimbInput = {
  pid: number;
  read: ChainReading;
  ordering: Ordering;
  levels: number;
};

/**
 * The client of an MCP process is the nearest Claude above it. The climb walks from the MCP pid up and stops at the
 * first Claude; processes in between are not judged, only classified so that an unknown one stops the climb. A
 * parent that the rule proves gone gives none; anything that cannot be decided gives undecidable.
 */
export function nearestClaudeOf(input: ClimbInput): NearestClaude {
  const { read } = input;
  if (read.status !== "available") return undecided("chain_unavailable");
  const mcp = read.links[0];
  if (mcp === undefined || mcp.pid !== input.pid)
    return undecided("no_mcp_link");
  return climb(input, read.links, read.end, mcp, 1);
}

function climb(
  input: ClimbInput,
  links: readonly ChainLink[],
  end: ChainEnd,
  child: ChainLink,
  index: number
): NearestClaude {
  const parent = links[index];
  if (parent === undefined) return endResult(end);
  if (index > input.levels) return undecided("limit_reached");
  if (parent.pid !== child.ppid) return undecided("chain_broken");
  const ordered = ORDER_RULES[input.ordering](child, parent);
  if (ordered !== undefined) return ordered;
  return throughKind(input, links, end, parent, index);
}

function throughKind(
  input: ClimbInput,
  links: readonly ChainLink[],
  end: ChainEnd,
  parent: ChainLink,
  index: number
): NearestClaude {
  if (parent.kind === "claude") return foundAt(parent);
  if (parent.kind === "unknown") return undecided("kind_unknown");
  return climb(input, links, end, parent, index + 1);
}

/** The ordering rule of each platform: a dispatch table, so no platform is a branch in the climb. */
const ORDER_RULES: Record<
  Ordering,
  (child: ChainLink, parent: ChainLink) => NearestClaude | undefined
> = {
  reparented: () => undefined,
  start_strict: (child, parent) => {
    const childMs = epochOf(child.start);
    const parentMs = epochOf(parent.start);
    if (childMs === undefined || parentMs === undefined) {
      return undecided("start_missing");
    }
    if (parentMs > childMs) return { status: "none", reason: "parent_gone" };
    if (parentMs === childMs) return undecided("start_tie");
    return undefined;
  }
};

function epochOf(start: LinkStart | undefined): number | undefined {
  if (start === undefined || start.kind !== "epoch") return undefined;
  return start.ms;
}

function foundAt(link: ChainLink): NearestClaude {
  if (link.start === undefined) return undecided("start_missing");
  return { status: "found", pid: link.pid, start: link.start };
}

/** What the end of a reading means when no Claude was found above the last link read. */
function endResult(end: ChainEnd): NearestClaude {
  if (end === "root") return { status: "none", reason: "chain_end" };
  if (end === "gone") return { status: "none", reason: "parent_gone" };
  if (end === "unreadable") return undecided("link_unreadable");
  return undecided("limit_reached");
}

function undecided(reason: UndecidableReason): NearestClaude {
  return { status: "undecidable", reason };
}

/** The text of a start instant on the wire: the epoch digits, or the token. */
export function linkStartText(start: LinkStart): string {
  if (start.kind === "epoch") return String(start.ms);
  return start.token;
}
