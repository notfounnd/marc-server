/**
 * Slot model for the daemon. The binding in sessions.json is the local
 * authority that links a thread and a profile to a native session. Presence
 * and state are derived from it and from live sources. The types and the key
 * live here; the state derivation lives in session-state.ts and is re-exported.
 * Nothing here does I/O.
 */

import type { ClientName } from "./client-identity.js";
import type { HandoffMarker } from "./activation-handoff.js";
import type {
  CodexProcessesRead,
  ProcessIdentity,
  ProcessTableRead
} from "./process-table.js";

export {
  RESERVATION_TTL_MS,
  deriveSlotState,
  isFreeState
} from "./session-state.js";

export type SlotKey = {
  workspaceId: string;
  threadId: string;
  profile: string;
};

export type BindingOrigin = "open" | "adopted" | "supervisor";

/** A reservation holds an ownerToken and no clientStartedAt; a heartbeat may already carry clientPid. */
export type BindingOwner = {
  clientPid?: number;
  clientStartedAt?: number;
  /** The generation of the workspace's Codex host the owner runs under, for a hosted session. */
  hostGeneration?: number;
  ownerToken?: string;
  reservedAt?: string;
  lastHeartbeatAt?: string;
};

export type BindingConflict = {
  sessionId: string;
  at: string;
};

export type SessionBinding = {
  workspaceId: string;
  threadId: string;
  profile: string;
  client: ClientName;
  nativeSessionId: string;
  envSessionId?: string;
  previousSessionId?: string;
  sessionChangedAt?: string;
  hostId: string;
  origin: BindingOrigin;
  generation: number;
  owner: BindingOwner;
  boundAt: string;
  observedAt?: string;
  endedAt?: string;
  conflicts: BindingConflict[];
  /** The session's total cost as the last supervised turn reported it. The next turn's cost is the delta. */
  lastCostUsd?: number;
  /**
   * A Codex thread that the App Server has not named yet: nativeSessionId then holds pendingNativeIdOf(runId),
   * a marker that never matches a real thread or a call identity. The recorded id clears this flag.
   */
  nativeSessionPending?: boolean;
  /** The thread's running token total as the last supervised turn reported it. The next turn's tokens are the delta. */
  lastTokenTotal?: TokenTotalsRecord;
};

/** Token counts of one total, with cachedInput a subset of input and reasoning a subset of output. */
export type TokenTotalsRecord = {
  input: number;
  cachedInput: number;
  output: number;
};

/** The placeholder id of a Codex thread not yet named by the App Server. It is never sent to a client. */
export function pendingNativeIdOf(runId: string): string {
  return `pending:${runId}`;
}

export type RegistryFile = {
  version: 1;
  generation: number;
  slots: Record<string, SessionBinding>;
};

/**
 * One entry per Claude Code session the user has on this host, interactive or
 * background, from `claude agents --json` (no --all, no folder filter). Entries
 * without a pid are not live processes and are dropped by the reader. An entry
 * with a pid that does not validate makes the whole source unavailable.
 */
export type ClientProcess = {
  pid: number;
  startedAt: number;
  sessionId: string;
  status: string;
};

export type AgentsSource =
  | { status: "available"; processes: ClientProcess[] }
  | { status: "unavailable"; reason: string };

export type McpLeaseSource = {
  nativeSessionId: string;
  pid: number;
  hostId: string;
};

/**
 * An identified Codex lease of this workspace, fresh or expired. Its host is the MCP process's parent
 * (hostPid), and expiresAt is the last identified call plus the lease window, in epoch milliseconds.
 */
export type CodexLeaseSource = {
  nativeSessionId: string;
  hostPid: number;
  hostId: string;
  expiresAt: number;
  /**
   * The start instant of the host process this lease was identified under, read from the table when the lease is
   * judged. A lease whose host instance differs from the slot's owner never proves that owner present.
   */
  hostStartedAt?: number;
};

/**
 * The hosted side of a Codex session that its owner runs under the daemon's host: the host's current generation, the
 * host's own process as its record shows it while up, and whether the thread listens on the host's channel.
 */
export type HostedSource = {
  generation?: number;
  identity?: ProcessIdentity;
  listening: boolean;
  /**
   * A turn runs on this session in the host, by the host's own turn notifications. It is a busy fact only: the reason
   * and the remote copy do not depend on it. Absent means no turn is known to run.
   */
  busy?: boolean;
};

export type PresenceSources = {
  hostId: string;
  agents: AgentsSource;
  mcpLeases: McpLeaseSource[];
  /** The listening of the slot. A Codex slot counts only its hosted channel and its verified delegated listener. */
  listening: boolean;
  /** Codex slots judge their host here. Absent when no Codex slot was read, and the Claude rules never use it. */
  hostTable?: ProcessTableRead;
  /** Codex slots judge their sessions here. Absent is the same as an empty list. */
  codexLeases?: CodexLeaseSource[];
  /**
   * Codex slots: the host's resume processes. Read only when a Codex slot would otherwise be free, and absent until
   * then. A free outcome that stands without this reading was not checked against the command lines.
   */
  codexProcesses?: CodexProcessesRead;
  /** Codex slots: the hosted side of the session, when its owner runs under the host. */
  hosted?: HostedSource;
  /** Codex slots: a delegated listener of the session is verified on this host, by its strict evidence. */
  delegatedVerified?: boolean;
  /** Codex slots: the handoff markers of the thread's granted reservations. Each one is judged against the session now. */
  handoffs?: HandoffMarker[];
  /** Codex slots: this workspace host's client URL. A resume that names it with --remote is a client of this host. */
  hostEndpoint?: string;
};

export type SlotStateName =
  | "unbound"
  | "online"
  | "reserved"
  | "ended"
  | "unknown"
  | "conflict";

/** pastConflict is true when a recorded conflict no longer has a live session behind it. */
export type SlotDetails = {
  busy: boolean;
  listening: boolean;
  reason: string;
  pastConflict: boolean;
};

/**
 * resumedBy is set only for session_resumed: the single listed process that took the
 * bound session over from an owner that is provably gone. Observation matches it by
 * pid, startedAt and session, so a different verified instance cannot take the slot.
 */
export type SlotState = {
  state: SlotStateName;
  details: SlotDetails;
  resumedBy?: ClientProcess;
};

/** Request and result shapes of slot operations: observe, acquire and owner calls. */
export type Refusal = {
  decision: "refused";
  reason: string;
  currentGeneration?: number;
};

export type ObservedClient = {
  /** Absent is the legacy Claude Code format, the same as "claude-code". */
  client?: ClientName;
  nativeSessionId: string;
  envSessionId?: string;
  clientPid: number;
  clientStartedAt?: number;
  hostId: string;
};

export type ObserveInput = {
  slot: SlotKey;
  role: string | undefined;
  observedAt: string;
  identity: ObservedClient;
};

export type ObserveResult =
  | { decision: "ignored"; reason: string }
  | {
      decision:
        | "adopted"
        | "refreshed"
        | "claimed"
        | "reconciled"
        | "resumed"
        | "conflict_recorded";
      generation: number;
    };

/** The host generation a reservation carries as its owner, and nothing at all for a session that is not hosted. */
export function hostOwnerOf(hostGeneration: number | undefined): {
  hostGeneration?: number;
} {
  if (hostGeneration === undefined) return {};
  return { hostGeneration };
}

export type OwnerCall = {
  slot: SlotKey;
  generation: number;
  ownerToken: string;
};

export type HeartbeatInput = OwnerCall & {
  clientPid?: number;
  clientStartedAt?: number;
};

export type OwnerResult =
  | { decision: "renewed" | "released" | "recorded" }
  | Refusal;

export function slotKey(slot: SlotKey): string {
  return `${slot.workspaceId}:${slot.threadId}:${slot.profile}`;
}
