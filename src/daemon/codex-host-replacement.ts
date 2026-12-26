/**
 * When a ready Codex host is replaced. The host follows the executable the resolver finds now: when its canonical path,
 * size or date differs from the one the host started with, the host is replaced once no use holds it. The decision
 * never reads a version. It keeps the current host on every doubt: an unresolved substitute, an unreadable use, a use
 * that holds it. The signature proves a changed file, not equal content: a replacement that keeps path, size and date
 * is not distinguished, which is a declared limit.
 */
import { realpath, stat } from "node:fs/promises";
import type { HostUse } from "../core/codex-host-policy.js";

export type ExecutableSignature = {
  path: string;
  size: number;
  mtimeMs: number;
};

export type ReplacementVerdict =
  | { action: "keep"; reason: ReplacementKeep }
  | { action: "replace"; substitute: ExecutableSignature };

export type ReplacementKeep =
  | "substitute_unresolved"
  | "same_executable"
  | "use_unreadable"
  | "in_use";

export type ReplacementInput = {
  /** The executable the host started with, recorded at its start. */
  current: ExecutableSignature | undefined;
  /** The path the resolver finds now. Undefined when the resolution is refused. */
  resolved: string | undefined;
  signatureOf(path: string): Promise<ExecutableSignature | undefined>;
  /** The host's uses. Undefined when they cannot be read, which never proves the host idle. */
  usage(): Promise<HostUse | undefined>;
};

/** The canonical path, size and date of a file, or undefined when it is not a readable file. */
export async function executableSignatureOf(
  path: string
): Promise<ExecutableSignature | undefined> {
  try {
    const canonical = await realpath(path);
    const facts = await stat(canonical);
    if (!facts.isFile()) return undefined;
    return { path: canonical, size: facts.size, mtimeMs: facts.mtimeMs };
  } catch {
    return undefined;
  }
}

/** Two signatures name the same executable only when the path, the size and the date all match. */
export function sameExecutable(
  current: ExecutableSignature | undefined,
  next: ExecutableSignature
): boolean {
  return (
    current !== undefined &&
    current.path === next.path &&
    current.size === next.size &&
    current.mtimeMs === next.mtimeMs
  );
}

/**
 * The five conditions of use: connections, turns, the queue, approvals and pending reservations. Any one of them
 * holds the host, in any of its sessions.
 */
export function isInUse(use: HostUse): boolean {
  return (
    use.connections > 0 ||
    use.activeTurns > 0 ||
    use.queuedEntries > 0 ||
    use.pendingApprovals > 0 ||
    use.pendingReservations > 0
  );
}

/** The replacement decision. Every doubt keeps the current host: only a proven change of an idle host replaces it. */
export async function replacementOf(
  input: ReplacementInput
): Promise<ReplacementVerdict> {
  if (input.resolved === undefined) {
    return { action: "keep", reason: "substitute_unresolved" };
  }
  const substitute = await input.signatureOf(input.resolved);
  if (substitute === undefined) {
    return { action: "keep", reason: "substitute_unresolved" };
  }
  if (sameExecutable(input.current, substitute)) {
    return { action: "keep", reason: "same_executable" };
  }
  const use = await input.usage();
  if (use === undefined) return { action: "keep", reason: "use_unreadable" };
  if (isInUse(use)) return { action: "keep", reason: "in_use" };
  return { action: "replace", substitute };
}
