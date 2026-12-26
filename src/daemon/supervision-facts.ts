import type {
  SlotFacts,
  SupervisionStatus
} from "../core/activation-supervision-types.js";
import { clientOf } from "../core/agent-launch.js";
import { adapterFor } from "../core/client-adapters.js";
import { HOSTED_CLIENT_REASON } from "../core/session-state-codex.js";
import { RESERVATION_TTL_MS } from "../core/session-state.js";
import type {
  SessionBinding,
  SlotKey,
  SlotState,
  SlotStateName
} from "../core/session-slots.js";
import type { WorkspaceInfo } from "../core/types.js";
import { listAgentProfiles } from "../core/workspace.js";
import { hostedListeningFor } from "./listener-hosted.js";
import { turnRunningOf } from "../core/codex-queue-listening.js";
import { queueListeningFor } from "./listener-queue.js";
import { delegatedListeningFor } from "./listener-verify.js";
import type { SessionServices } from "./session-views.js";
import { probeFor } from "./session-views.js";
import type { ThreadFile } from "./thread-store.js";
import type { SupervisionOptions } from "./supervision-runner.js";

/** The reason of a presence-dependent card while the daemon has not waited one lease TTL. */
export const CHECKING_SESSIONS = "checking_sessions";

/** Before this many milliseconds after the start, nothing that depends on presence is decided. */
export const PRESENCE_GRACE_MS = RESERVATION_TTL_MS;

/** The holder of a supervised reservation. It is stable per mention and recipient, so a retry reuses it. */
export function holderOf(messageId: string, recipient: string): string {
  return `supervisor:${messageId}:${recipient}`;
}

export function slotOf(
  workspace: WorkspaceInfo,
  threadId: string,
  profile: string
): SlotKey {
  return { workspaceId: workspace.id, threadId, profile };
}

/** True while the grace window after the daemon start is open, judged on the instant the caller reads. */
export function inGraceAt(options: SupervisionOptions, now: string): boolean {
  return Date.parse(now) < options.startedAt + PRESENCE_GRACE_MS;
}

/** The architect profiles that can be woken: the role, and a client with an adapter. Developers never are. */
export async function supportedArchitectsOf(
  workspace: WorkspaceInfo
): Promise<string[]> {
  const profiles = await listAgentProfiles(workspace.rootPath);
  return profiles
    .filter(
      (profile) =>
        profile.role === "architect" &&
        adapterFor(clientOf(profile)) !== undefined
    )
    .map((profile) => profile.id);
}

const UNBOUND: SlotFacts = {
  state: "unbound",
  details: {
    busy: false,
    listening: false,
    reason: "no_binding",
    pastConflict: false
  },
  sameHost: true,
  identityVerified: false
};

/**
 * The online reasons that prove a live client holds the session. A turn, a call, a listener, a native resume and an
 * owner all show an occupant. None of them proves its identity: that stays with identityVerified.
 */
const OCCUPANT_REASONS: ReadonlySet<string> = new Set([
  "owner_listed",
  "resume_process_found",
  HOSTED_CLIENT_REASON,
  "identified_call_fresh",
  "turn_running",
  "listening_delegated",
  "listening_hosted",
  "hosted_idle",
  "notified"
]);

/** True when an online slot's reason proves a live occupant (SlotFacts.occupantProven). */
export function occupantProvenOf(state: {
  state: SlotStateName;
  details: { reason: string };
}): boolean {
  return state.state === "online" && OCCUPANT_REASONS.has(state.details.reason);
}

/** Codex probes read as unknown while the host is alive: an idle session with no call, or a lease that lapsed. */
const OPEN_IDLE_REASONS: ReadonlySet<string> = new Set([
  "idle_no_call",
  "lease_expired_host_alive"
]);

/**
 * The probe as a judgment reads it. An open Codex session with no listener is a live occupant that does not listen, so
 * it judges like a resumed process: its card waits as not_listening, and the rejudge starts it once the session closes.
 * The probe, the slot state and the copy keep the unknown reading.
 */
export function judgedProbeOf(probe: SlotState): SlotState {
  if (probe.state !== "unknown") return probe;
  if (!OPEN_IDLE_REASONS.has(probe.details.reason)) return probe;
  return {
    state: "online",
    details: { ...probe.details, reason: "resume_process_found" }
  };
}

/**
 * The slot facts one judgment reads. It runs inside the thread's queue, so the file is the one it writes. An
 * occupant counts as identity-verified only when its process matches the owner's pid, start and session,
 * which is the owner_listed reason of the derived state. A verified delegated wait counts as listening in
 * the details and in its own flag, which is the only way an unknown slot counts as listening.
 */
export async function slotFactsOf(
  sessions: SessionServices,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined,
  file: ThreadFile
): Promise<SlotFacts> {
  if (binding === undefined) return UNBOUND;
  const state = judgedProbeOf(await probeFor(sessions, workspace)(binding));
  const delegated = await delegatedListeningFor(
    sessions,
    workspace,
    binding.threadId,
    file,
    binding.profile
  );
  const hosted = await hostedListeningFor(sessions.hosted, workspace, binding);
  const queue = await queueListeningFor(
    sessions.presence,
    workspace,
    binding,
    turnRunningOf(state)
  );
  return {
    state: state.state,
    details: {
      ...state.details,
      listening: state.details.listening || delegated || hosted || queue
    },
    sameHost: binding.hostId === sessions.presence.hostId,
    identityVerified:
      state.state === "online" && state.details.reason === "owner_listed",
    occupantProven: occupantProvenOf(state),
    delegatedListening: delegated,
    hostedListening: hosted,
    queueListening: queue
  };
}

/** The refusal every supervision route answers with. The status is the card's state, when there is one. */
export type Refused = {
  decision: "refused";
  reason: string;
  status?: SupervisionStatus;
};

export function refusedWith(
  reason: string,
  status?: SupervisionStatus
): Refused {
  return status === undefined
    ? { decision: "refused", reason }
    : { decision: "refused", reason, status };
}
