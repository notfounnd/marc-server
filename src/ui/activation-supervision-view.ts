import type { ActivationStageId } from "./types.js";

/** The statuses of a supervisor card, as the daemon names them. The panel shows the pending ones only. */
export type ActivationSupervisionStatus =
  | "waiting"
  | "awaiting_confirmation"
  | "starting"
  | "running"
  | "failed"
  | "done"
  | "declined"
  | "expired"
  | "superseded";

/** One open permission request of a running card, as the panel lists it. */
export type ActivationPermissionView = {
  requestId: string;
  toolName: string;
  summary: string;
  createdAt: string;
  expiresAt: string;
};

/** The host target a decision on a host request names. The daemon reads it back from the body. */
export type ActivationHostTarget = {
  workspaceKey: string;
  generation: number;
  nativeSessionId: string;
  nativeRequestKey: string;
};

/**
 * An open host request, as the panel lists it. The recipient is the profile whose slot runs the Codex session,
 * or null when no slot of the thread names that session.
 */
export type ActivationHostPermissionView = ActivationPermissionView & {
  recipient: string | null;
  host: ActivationHostTarget;
};

/** The tokens of a Codex turn: the total is input plus output, and cached is the part of input served from cache. */
export type ActivationTokenCount = {
  total: number;
  cached: number;
};

/** A supervisor card: a start awaiting approval, a wait, a running turn or a failed turn. */
export type ActivationSupervisionCard = {
  messageId: string;
  recipient: string;
  stage: ActivationStageId;
  status: ActivationSupervisionStatus;
  reason?: string;
  expiresAt: string;
  attempt: number;
  permissions: ActivationPermissionView[];
  /** The instant a running turn stops. */
  deadlineAt?: string;
  /** The turn's cost in USD, as the client reported it. */
  costUsd?: number;
  /** The turn's tokens for a Codex turn, when the count was read. */
  tokens?: ActivationTokenCount;
  /** The whole minutes a failed turn was allowed to run. Absent when the daemon lacks one of its instants. */
  turnMinutes?: number;
  /** True when the daemon's start rule accepts Retry now. */
  canRetry: boolean;
  /** True when the daemon's start rule accepts Continue now. */
  canContinue: boolean;
};
