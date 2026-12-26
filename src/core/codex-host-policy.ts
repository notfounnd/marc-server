/**
 * The lifecycle policy of a workspace's Codex host. The host is a long-lived App Server that the daemon owns and
 * starts on demand. It stops only after a grace period with nothing in use: no connection, turn, queued entry,
 * approval or pending reservation. Nothing here starts or stops a process, so every rule is testable as data.
 */

/** The idle grace period before an unused host stops. A constant on purpose: a user setting is not needed. */
export const HOST_IDLE_GRACE_MS = 5 * 60_000;

/** How often the daemon checks whether a live host has gone idle. */
export const HOST_SWEEP_MS = 60_000;

/** What keeps a host in use. Each count is taken at the same instant. */
export type HostUse = {
  connections: number;
  activeTurns: number;
  queuedEntries: number;
  pendingApprovals: number;
  pendingReservations: number;
};

/** A host with nothing attached to it. */
export const NO_HOST_USE: HostUse = {
  connections: 0,
  activeTurns: 0,
  queuedEntries: 0,
  pendingApprovals: 0,
  pendingReservations: 0
};

const USE_KEYS: readonly (keyof HostUse)[] = [
  "connections",
  "activeTurns",
  "queuedEntries",
  "pendingApprovals",
  "pendingReservations"
];

/** True when any consumer is present. A host in use never stops for its time limit. */
export function isInUse(use: HostUse): boolean {
  return USE_KEYS.some((key) => use[key] > 0);
}

/**
 * The instant the host became idle, or undefined while it is in use. An idle host keeps the instant it first
 * became idle, so the grace period counts from there and not from each check.
 */
export function idleSinceOf(
  previous: number | undefined,
  use: HostUse,
  now: number
): number | undefined {
  if (isInUse(use)) return undefined;
  return previous ?? now;
}

/** True only when the host is idle and its grace period has ended. */
export function shouldStopHost(input: {
  use: HostUse;
  idleSince: number | undefined;
  now: number;
  graceMs: number;
}): boolean {
  if (isInUse(input.use)) return false;
  if (input.idleSince === undefined) return false;
  return input.now - input.idleSince >= input.graceMs;
}

/** The phases of one workspace's host. `absent` means no process is running for it. */
export type HostPhase = "absent" | "starting" | "ready" | "stopping";

/** The events that move a host between phases. */
export type HostEvent = "start" | "ready" | "exited" | "stop" | "stopped";

const TRANSITIONS: Readonly<
  Record<HostPhase, Readonly<Partial<Record<HostEvent, HostPhase>>>>
> = {
  absent: { start: "starting" },
  starting: { ready: "ready", exited: "absent" },
  ready: { exited: "absent", stop: "stopping" },
  stopping: { stopped: "absent", exited: "absent" }
};

export type HostTransition =
  | { status: "moved"; phase: HostPhase }
  | { status: "refused"; phase: HostPhase };

/** The phase after an event. An event that the phase does not accept leaves it where it is, and is refused. */
export function nextPhase(phase: HostPhase, event: HostEvent): HostTransition {
  const next = TRANSITIONS[phase][event];
  if (next === undefined) return { status: "refused", phase };
  return { status: "moved", phase: next };
}
