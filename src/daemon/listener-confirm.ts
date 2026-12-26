import {
  slotKey,
  type ObserveInput,
  type SessionBinding,
  type SlotKey
} from "../core/session-slots.js";
import {
  listenersOf,
  pruneListeners,
  type ListenerEnrollment
} from "./listener-file.js";
import { bindingIn } from "./listener-verify.js";
import type { ResolvedIdentity } from "./presence.js";
import type { SessionProbe } from "./session-registry.js";
import { confirmStep, type ListenerStep } from "./listener-steps.js";
import {
  observationView,
  planObservation,
  type ObservationPlan
} from "./session-observation.js";
import {
  commitObservation,
  observeRefusal,
  type ActionContext
} from "./session-transitions.js";
import type { ThreadFile } from "./thread-store.js";

/**
 * What a principal's confirm needs. The identity and the role are read before the queue step, as the observe
 * route reads them. The probe runs inside the step, on the slot the queue file holds, as observeIn does.
 */
export type ConfirmAdoptInput = {
  workspaceId: string;
  threadId: string;
  enrollmentId: string;
  /** The principal's identity as the daemon resolves it, the same read the observe route makes. */
  principal: ResolvedIdentity;
  /** The daemon's own host. The principal and the enrollment must both be on it. */
  hostId: string;
  /** The registered role of a profile, or undefined when the profile is not registered. */
  roleOf: (profile: string) => string | undefined;
  probe: SessionProbe;
  nowMs: number;
};

/** A file the final confirm may judge, or the reason the plan refused before any confirm ran. */
type Candidate = { file: ThreadFile } | { refusal: string };

/** What a plan does to the slot: keep it as it is, commit the observation, or refuse with a reason. */
type PlanOutcome =
  | { kind: "keep" }
  | { kind: "commit" }
  | { kind: "refuse"; reason: string };

/**
 * The dispatch table of the observation plans. Only a refresh of the owner already in place keeps the slot, and
 * only an adopt or a resume takes it. The rest refuse with a reason and record nothing: a claim never becomes
 * ownership through a confirm, a conflict is not recorded here, and a reconcile never changes the session.
 */
const OUTCOME_BY_PLAN: Record<ObservationPlan, PlanOutcome> = {
  refresh: { kind: "keep" },
  adopt: { kind: "commit" },
  resume: { kind: "commit" },
  claim: { kind: "refuse", reason: "claim_refused" },
  reconcile: { kind: "refuse", reason: "reconcile" },
  conflict: { kind: "refuse", reason: "conflict" },
  unverified: { kind: "refuse", reason: "identity_unverified" },
  stale: { kind: "refuse", reason: "stale_observation" }
};

/**
 * Confirms an enrollment for a principal that may first take its slot. Every refusal returns before a write,
 * and only the final confirm of the candidate writes, once, with the adoption and the delegation together.
 * `confirm` is the port of that final step. It defaults to confirmStep, and a test replaces it to prove that a
 * refusal after the plan writes nothing.
 */
export async function confirmAdoptStep(
  file: ThreadFile,
  input: ConfirmAdoptInput,
  confirm: typeof confirmStep = confirmStep
): Promise<ListenerStep> {
  const enrollment = enrollmentOf(file, input);
  if (enrollment === undefined) return refused("enrollment_not_found");
  const role = input.roleOf(enrollment.recipient);
  const roleReason = observeRefusal(role);
  if (roleReason !== undefined) return refused(roleReason);
  const slot: SlotKey = {
    workspaceId: input.workspaceId,
    threadId: input.threadId,
    profile: enrollment.recipient
  };
  const current = file.slots[slotKey(slot)];
  if (current !== undefined && !sameSession(current, input)) {
    return refused("session_mismatch");
  }
  const hostReason = hostRefusalOf(enrollment, input);
  if (hostReason !== undefined) return refused(hostReason);
  const candidate = await candidateOf(file, { slot, role, current, input });
  if ("refusal" in candidate) return refused(candidate.refusal);
  return confirm(
    candidate.file,
    {
      principalSessionId: input.principal.nativeSessionId,
      enrollmentId: input.enrollmentId
    },
    (recipient) =>
      bindingIn(candidate.file, input.workspaceId, input.threadId, recipient),
    input.nowMs
  );
}

function enrollmentOf(
  file: ThreadFile,
  input: ConfirmAdoptInput
): ListenerEnrollment | undefined {
  const { enrollments } = pruneListeners(listenersOf(file), input.nowMs);
  return enrollments.find((item) => item.enrollmentId === input.enrollmentId);
}

function sameSession(
  binding: SessionBinding,
  input: ConfirmAdoptInput
): boolean {
  return binding.nativeSessionId === input.principal.nativeSessionId;
}

/** A principal whose start instant cannot be read is refused: no host can be proven to be the owner. */
function hostRefusalOf(
  enrollment: ListenerEnrollment,
  input: ConfirmAdoptInput
): string | undefined {
  if (input.principal.clientStartedAt === undefined) {
    return "host_start_unreadable";
  }
  if (sameHost(enrollment, input)) return undefined;
  return "host_mismatch";
}

/** The same machine, the same host process and the same start instant, for the principal and the enrollment. */
function sameHost(
  enrollment: ListenerEnrollment,
  input: ConfirmAdoptInput
): boolean {
  const { principal } = input;
  return (
    principal.hostId === enrollment.hostId &&
    enrollment.hostId === input.hostId &&
    principal.clientPid === enrollment.hostPid &&
    principal.clientStartedAt === enrollment.hostStartedAt
  );
}

type PlanScope = {
  slot: SlotKey;
  role: string | undefined;
  current: SessionBinding | undefined;
  input: ConfirmAdoptInput;
};

/**
 * Plans the observation of the principal on the queue file and applies the plan to a candidate. The candidate is
 * in memory only: the caller hands it to the final confirm, and a refusal leaves the file as it was.
 */
async function candidateOf(
  file: ThreadFile,
  scope: PlanScope
): Promise<Candidate> {
  const { slot, role, current, input } = scope;
  const observedAt = new Date(input.nowMs).toISOString();
  const state = current === undefined ? undefined : await input.probe(current);
  const observation: ObserveInput = {
    slot,
    role,
    observedAt,
    identity: input.principal
  };
  const plan = planObservation(
    current,
    observation,
    observationView(state, input.principal)
  );
  const outcome = OUTCOME_BY_PLAN[plan];
  if (outcome.kind === "refuse") return { refusal: outcome.reason };
  if (outcome.kind === "keep") return { file };
  return committedOf(plan, file, { slot, current, observation, observedAt });
}

function committedOf(
  plan: ObservationPlan,
  file: ThreadFile,
  scope: {
    slot: SlotKey;
    current: SessionBinding | undefined;
    observation: ObserveInput;
    observedAt: string;
  }
): Candidate {
  const context: ActionContext = {
    file,
    key: slotKey(scope.slot),
    slot: scope.slot,
    current: scope.current,
    input: scope.observation,
    now: scope.observedAt
  };
  const commit = commitObservation(plan, context);
  if (commit.file === undefined) {
    return { refusal: "observation_not_committed" };
  }
  return { file: commit.file };
}

function refused(reason: string): ListenerStep {
  return { value: { decision: "refused", reason } };
}
