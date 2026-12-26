import { randomUUID } from "node:crypto";
import {
  delegationLive,
  startOfPid,
  type DelegationFacts
} from "../core/listener-identity.js";
import type { ProcessTableRead } from "../core/process-table.js";
import type { SessionBinding } from "../core/session-slots.js";
import {
  DELEGATION_TTL_MS,
  ENROLLMENT_TTL_MS,
  listenersOf,
  pruneListeners,
  waitHashOf,
  type ListenerDelegation,
  type ListenerState
} from "./listener-file.js";
import type { ThreadFile } from "./thread-store.js";

/** The answer of one listener step. A refusal carries no file, so nothing is written. */
export type ListenerReply =
  | { decision: "enrolled"; enrollmentId: string }
  | { decision: "confirmed" }
  | { decision: "armed"; waitId: string }
  | { decision: "revoked" }
  | { decision: "refused"; reason: string; next?: string };

export type ListenerStep = { value: ListenerReply; file?: ThreadFile };

export type EnrollFacts = {
  helperSessionId: string;
  recipient: string;
  hostId: string;
  hostPid: number;
  hostStartedAt: number;
};

/** Records a helper's request to be delegated. It stays pending until the principal confirms it. */
export function enrollStep(
  file: ThreadFile,
  facts: EnrollFacts,
  nowMs: number,
  newId: () => string = randomUUID
): ListenerStep {
  const state = pruneListeners(listenersOf(file), nowMs);
  const enrollmentId = newId();
  const entry = {
    enrollmentId,
    ...facts,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ENROLLMENT_TTL_MS).toISOString()
  };
  const enrollments = [...state.enrollments, entry];
  return {
    value: { decision: "enrolled", enrollmentId },
    file: withListeners(file, { ...state, enrollments })
  };
}

export type ConfirmFacts = {
  principalSessionId: string;
  enrollmentId: string;
};

/**
 * Turns a pending enrollment into a delegation. Only the slot's own session confirms, and only for the
 * host that owns the slot. A new delegation for the same recipient replaces the one before it.
 */
export function confirmStep(
  file: ThreadFile,
  facts: ConfirmFacts,
  bindingOf: (recipient: string) => SessionBinding | undefined,
  nowMs: number
): ListenerStep {
  const state = pruneListeners(listenersOf(file), nowMs);
  const enrollment = state.enrollments.find(
    (item) => item.enrollmentId === facts.enrollmentId
  );
  if (enrollment === undefined) return refused("enrollment_not_found");
  const binding = bindingOf(enrollment.recipient);
  if (binding === undefined) return refused("no_binding");
  if (binding.nativeSessionId !== facts.principalSessionId) {
    return refused("session_mismatch");
  }
  if (!ownsHost(binding, enrollment)) return refused("host_mismatch");
  const delegation: ListenerDelegation = {
    principalSessionId: facts.principalSessionId,
    helperSessionId: enrollment.helperSessionId,
    recipient: enrollment.recipient,
    hostId: enrollment.hostId,
    hostPid: enrollment.hostPid,
    hostStartedAt: enrollment.hostStartedAt,
    generation: binding.generation,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + DELEGATION_TTL_MS).toISOString()
  };
  const next: ListenerState = {
    enrollments: state.enrollments.filter(
      (item) => item.enrollmentId !== enrollment.enrollmentId
    ),
    delegations: [
      ...state.delegations.filter(
        (item) => item.recipient !== enrollment.recipient
      ),
      delegation
    ]
  };
  return { value: { decision: "confirmed" }, file: withListeners(file, next) };
}

export type ArmFacts = {
  helperSessionId: string;
  recipient: string;
  /** The parent pid of the helper's call, which must be the delegated host. */
  ppid: number;
  table: ProcessTableRead;
};

/**
 * Arms the helper's listener. Only the delegated helper arms it, on its own host, while the delegation
 * is live. The wait id is new on every arm, and only its hash is kept, so the arm before it stops working.
 */
export function armStep(
  file: ThreadFile,
  facts: ArmFacts,
  bindingOf: (recipient: string) => SessionBinding | undefined,
  nowMs: number,
  newWaitId: () => string = () => randomUUID()
): ListenerStep {
  const state = pruneListeners(listenersOf(file), nowMs);
  const delegation = state.delegations.find(
    (item) =>
      item.recipient === facts.recipient &&
      item.helperSessionId === facts.helperSessionId
  );
  if (!delegationLive(delegation, bindingOf(facts.recipient), nowMs)) {
    return refused("delegation_not_live");
  }
  if (facts.ppid !== delegation?.hostPid) return refused("host_mismatch");
  if (!hostAlive(facts.table, delegation)) return refused("host_not_alive");
  const waitId = newWaitId();
  const delegations = state.delegations.map((item) =>
    item === delegation ? { ...item, waitHash: waitHashOf(waitId) } : item
  );
  return {
    value: { decision: "armed", waitId },
    file: withListeners(file, { ...state, delegations })
  };
}

export type RevokeFacts = {
  principalSessionId: string;
  recipient: string;
};

/** Removes the delegation of a recipient. Only its principal revokes it. */
export function revokeStep(
  file: ThreadFile,
  facts: RevokeFacts,
  nowMs: number
): ListenerStep {
  const state = pruneListeners(listenersOf(file), nowMs);
  const delegation = state.delegations.find(
    (item) => item.recipient === facts.recipient
  );
  if (delegation === undefined) return refused("delegation_not_found");
  if (delegation.principalSessionId !== facts.principalSessionId) {
    return refused("not_principal");
  }
  const delegations = state.delegations.filter((item) => item !== delegation);
  return {
    value: { decision: "revoked" },
    file: withListeners(file, { ...state, delegations })
  };
}

function refused(reason: string): ListenerStep {
  return { value: { decision: "refused", reason } };
}

function withListeners(file: ThreadFile, listeners: ListenerState): ThreadFile {
  return { ...file, listeners };
}

function ownsHost(
  binding: SessionBinding,
  enrollment: { hostPid: number; hostStartedAt: number }
): boolean {
  if (binding.owner.clientPid !== enrollment.hostPid) return false;
  return binding.owner.clientStartedAt === enrollment.hostStartedAt;
}

function hostAlive(
  table: ProcessTableRead,
  delegation: DelegationFacts | undefined
): boolean {
  if (delegation === undefined) return false;
  return startOfPid(table, delegation.hostPid) === delegation.hostStartedAt;
}
