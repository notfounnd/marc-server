import { createHash } from "node:crypto";
import { isRecord } from "../core/activation-rules.js";

/** A pending enrollment waits this long for the principal's confirmation. */
export const ENROLLMENT_TTL_MS = 10 * 60_000;

/** A confirmed delegation stays valid this long, unless it is revoked or its slot changes generation. */
export const DELEGATION_TTL_MS = 24 * 60 * 60_000;

/** The newest pending enrollments kept per thread. */
export const ENROLLMENT_LIMIT = 20;

/** A helper's request to be delegated, waiting for the principal to confirm it. */
export type ListenerEnrollment = {
  enrollmentId: string;
  helperSessionId: string;
  recipient: string;
  hostId: string;
  hostPid: number;
  hostStartedAt: number;
  createdAt: string;
  expiresAt: string;
};

/** The principal's confirmed delegation of one recipient's listener to one helper. */
export type ListenerDelegation = {
  principalSessionId: string;
  helperSessionId: string;
  recipient: string;
  hostId: string;
  hostPid: number;
  hostStartedAt: number;
  generation: number;
  createdAt: string;
  expiresAt: string;
  /** SHA-256 of the current wait id. The id itself is never stored. */
  waitHash?: string;
};

/** The listeners of one thread: pending enrollments and confirmed delegations, both bounded. */
export type ListenerState = {
  enrollments: ListenerEnrollment[];
  delegations: ListenerDelegation[];
};

/** The state of a thread that has no listeners yet. A fresh object, so callers cannot share it. */
export function listenersOf(file: {
  listeners?: ListenerState;
}): ListenerState {
  return file.listeners ?? { enrollments: [], delegations: [] };
}

/** Drops what has expired and bounds the enrollments. Expired delegations read as absent. */
export function pruneListeners(
  state: ListenerState,
  nowMs: number
): ListenerState {
  const enrollments = state.enrollments.filter(
    (item) => Date.parse(item.expiresAt) > nowMs
  );
  const delegations = state.delegations.filter(
    (item) => Date.parse(item.expiresAt) > nowMs
  );
  return { enrollments: enrollments.slice(-ENROLLMENT_LIMIT), delegations };
}

/** The stored form of a wait id: its hash, so the daemon never keeps the id itself. */
export function waitHashOf(waitId: string): string {
  return createHash("sha256").update(waitId).digest("hex");
}

/**
 * The write lock of a delegated waiter, named from its stored hash. The first 16 hex digits of the hash
 * name the lock, so the registry finds the lock without the wait id.
 */
export function delegatedLockKeyOf(threadId: string, waitHash: string): string {
  return `wait:${threadId}:delegated:${waitHash.slice(0, 16)}`;
}

/** Optional key only: a thread without listeners stays valid. */
export function isOptionalListeners(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.enrollments) &&
    value.enrollments.every(isEnrollment) &&
    Array.isArray(value.delegations) &&
    value.delegations.every(isDelegation)
  );
}

function isEnrollment(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isText(value.enrollmentId) &&
    isText(value.helperSessionId) &&
    isText(value.recipient) &&
    isText(value.hostId) &&
    isPid(value.hostPid) &&
    isEpoch(value.hostStartedAt) &&
    isText(value.createdAt) &&
    isText(value.expiresAt)
  );
}

function isDelegation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isText(value.principalSessionId) &&
    isText(value.helperSessionId) &&
    isText(value.recipient) &&
    isText(value.hostId) &&
    isPid(value.hostPid) &&
    isEpoch(value.hostStartedAt) &&
    Number.isInteger(value.generation) &&
    isText(value.createdAt) &&
    isText(value.expiresAt) &&
    (value.waitHash === undefined || isText(value.waitHash))
  );
}

function isText(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}

function isPid(value: unknown): boolean {
  return Number.isInteger(value) && Number(value) > 0;
}

function isEpoch(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}
