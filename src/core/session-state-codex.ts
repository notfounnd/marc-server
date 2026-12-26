/**
 * Presence rules for a Codex slot. Codex has no `claude agents` listing, so its host is judged by the pid and start
 * instant in the operating system's table, its hosted session by the host generation and the host's own process, and
 * its session by the identified calls its MCP process made, by a verified delegated listener, and by the native resume
 * processes that the host's command lines show. Each proof is narrow. A resume process blocks a free slot and grants no
 * identity, no listening and no ownership. A reading that failed is unknown, never free. Nothing here does I/O.
 */
import { notifiedBy } from "./session-state-handoff.js";
import {
  chainLeavesOf,
  type CodexResumeFact,
  type ProcessTableRead
} from "./process-table.js";
import type {
  ClientProcess,
  CodexLeaseSource,
  PresenceSources,
  SessionBinding,
  SlotState,
  SlotStateName
} from "./session-slots.js";

/** A reservation without its client's start is valid this long after its last stamp. Claude and Codex share it. */
export const RESERVATION_TTL_MS = 45_000;

type HostStatus = "alive" | "gone" | "undetermined";

type Facts = {
  binding: SessionBinding;
  sources: PresenceSources;
  now: number;
  sameHost: boolean;
  tableAvailable: boolean;
  /** The owner's own process, by the pid and start instant the owner recorded. */
  owner: HostStatus;
  /** Released by the daemon: it ended and holds no owner token, so no host or table reading can revive it. */
  released: boolean;
  /** The owner runs under the daemon's Codex host, which is the observed execution and not the switch's value. */
  hosted: boolean;
  hostedCurrent: boolean;
  hostedHost: HostStatus;
  reserved: boolean;
  reservationValid: boolean;
  /** An owner token, the owner's last heartbeat, and the owner's process alive: a supervised turn is running. */
  running: boolean;
  fresh: boolean;
  expired: boolean;
  delegated: boolean;
  /** A handoff marker of a granted reservation still holds for the session, and no negative proof came first. */
  notified: boolean;
};

type Outcome = {
  state: SlotStateName;
  reason: string;
  busy?: boolean;
  /** Set only by a single native resume of the session: the process the observation may take over as. */
  resumedBy?: ClientProcess;
};

type Rule = {
  when: (facts: Facts) => boolean;
  outcome: (facts: Facts) => Outcome;
};

function outcome(state: SlotStateName, reason: string, busy = false): Outcome {
  return { state, reason, busy };
}

/**
 * Evaluated in order; the first match decides. Place and table come first, so another machine or an unreadable table
 * never reads as online or free. A hosted owner is judged by the daemon's host and its current generation. A reservation
 * without its client's start is reserved before its host is judged, and an expired one stays unknown. A proof of
 * the session comes last: a supervised turn, a verified delegated listener, or a fresh identified call. A released or
 * gone owner is free only when no resume process of the session is seen, and a hosted owner whose host cannot be seen
 * is never free, because its daemon channel is the proof that matters and the stop of a host frees its owners.
 */
/**
 * The reason of a live resume whose `--remote` names this workspace host. The client is hosted here, so the slot is
 * occupied, and only this host may take it over. A resume of another URL keeps the resume_process_found reason.
 */
export const HOSTED_CLIENT_REASON = "resume_hosted_client";
/**
 * The reasons of a live session on the daemon's current host. Only an online state carries them, and a hosted reason
 * wins over the queue reading: the view, the copy gate and the route all read the same set.
 */
export const HOSTED_LIVE_REASONS: ReadonlySet<string> = new Set([
  "listening_hosted",
  "hosted_idle",
  HOSTED_CLIENT_REASON
]);
const CODEX_RULES: Rule[] = [
  {
    when: (facts) => !facts.sameHost,
    outcome: () => outcome("unknown", "other_host")
  },
  {
    when: (facts) => !facts.tableAvailable,
    outcome: () => outcome("unknown", "table_unavailable")
  },
  {
    when: (facts) => facts.released,
    outcome: (facts) => resumeOutcomeOf(facts, outcome("ended", "released"))
  },
  {
    when: (facts) => facts.hosted && !facts.hostedCurrent,
    outcome: () => outcome("unknown", "hosted_generation_stale")
  },
  {
    when: (facts) => facts.hosted && facts.hostedHost === "alive",
    outcome: hostedOutcomeOf
  },
  {
    when: (facts) => facts.hosted && facts.hostedHost === "gone",
    outcome: (facts) =>
      resumeOutcomeOf(facts, outcome("unknown", "host_unproven"))
  },
  {
    when: (facts) => facts.hosted,
    outcome: () => outcome("unknown", "host_unproven")
  },
  {
    when: (facts) => facts.reserved && facts.reservationValid,
    outcome: () => outcome("reserved", "reservation_active")
  },
  {
    when: (facts) => facts.reserved,
    outcome: () => outcome("unknown", "reservation_expired_unproven")
  },
  {
    when: (facts) => facts.owner === "undetermined",
    outcome: () => outcome("unknown", "host_unproven")
  },
  {
    when: (facts) => facts.owner === "gone",
    outcome: (facts) => resumeOutcomeOf(facts, outcome("ended", "host_gone"))
  },
  {
    when: (facts) => facts.running,
    outcome: () => outcome("online", "turn_running", true)
  },
  {
    when: (facts) => facts.delegated,
    outcome: () => outcome("online", "listening_delegated")
  },
  {
    when: (facts) => facts.notified,
    outcome: () => outcome("online", "notified", true)
  },
  {
    when: (facts) => facts.fresh,
    outcome: () => outcome("online", "identified_call_fresh")
  },
  {
    when: (facts) => facts.expired,
    outcome: () => outcome("unknown", "lease_expired_host_alive")
  },
  {
    when: () => true,
    outcome: () => outcome("unknown", "idle_no_call")
  }
];

/** Derives a Codex slot's state. The Claude rules are not used for a Codex binding. */
export function deriveCodexSlotState(
  binding: SessionBinding,
  sources: PresenceSources,
  now: number
): SlotState {
  const facts = factsOf(binding, sources, now);
  const rule = CODEX_RULES.find((candidate) => candidate.when(facts));
  const result = rule?.outcome(facts) ?? outcome("unknown", "idle_no_call");
  const resumedBy = result.resumedBy;
  return {
    state: result.state,
    details: {
      busy: result.busy === true,
      listening: sources.listening,
      reason: result.reason,
      pastConflict: binding.conflicts.length > 0
    },
    ...(resumedBy === undefined ? {} : { resumedBy })
  };
}

/**
 * A hosted session keeps its reason whether a turn runs on it or not. The busy fact of the host is attached only,
 * so the slot is busy while the turn runs and its reason and remote copy stay the same. A hosted session never takes
 * the handoff proof: the copy gate allows only its live reasons, so a handoff must not change them.
 */
function hostedOutcomeOf(facts: Facts): Outcome {
  const busy = facts.sources.hosted?.busy === true;
  if (facts.sources.hosted?.listening === true) {
    return outcome("online", "listening_hosted", busy);
  }
  return outcome("online", "hosted_idle", busy);
}

/**
 * A free outcome, unless the command lines show a native resume of the session. One resume chain is a live Codex process
 * that holds the session, so the slot is not free. Two independent chains are a conflict, and neither is adopted. An
 * unreadable reading is unknown. A missing reading keeps the free outcome, which the view always reads before it trusts it.
 */
function resumeOutcomeOf(facts: Facts, fallback: Outcome): Outcome {
  const read = facts.sources.codexProcesses;
  if (read === undefined) return fallback;
  if (read.status === "unavailable") {
    return outcome("unknown", "command_line_unreadable");
  }
  const matching = read.resumes.filter(
    (resume) => resume.nativeSessionId === facts.binding.nativeSessionId
  );
  if (matching.length === 0) return fallback;
  return chainOutcomeOf(
    matching,
    facts.sources.hostTable,
    facts.sources.hostEndpoint
  );
}

/**
 * The chain of one session's native resumes, judged in the host's table. A launcher chain of executables that share the
 * same resume is one process per chain: each native that is an ancestor of another native of the session is dropped, and
 * the leaves remain. One leaf is the process the principal presents, so it is the resumed process. Two leaves are two
 * independent chains, a conflict. A native whose row the table does not show cannot be placed in its chain, so the
 * reading is unknown, and no process is chosen. The executable's path plays no part, because shims share its name.
 */
function chainOutcomeOf(
  matching: CodexResumeFact[],
  table: ProcessTableRead | undefined,
  endpoint: string | undefined
): Outcome {
  if (table === undefined || table.status !== "available") {
    return outcome("unknown", "table_unavailable");
  }
  const rows = table.rows;
  const placed = matching.every((fact) =>
    rows.some((row) => row.pid === fact.pid && row.startedAt === fact.startedAt)
  );
  if (!placed) return outcome("unknown", "command_line_unreadable");
  const leaves = chainLeavesOf(matching, rows);
  if (leaves.length === 0) return outcome("unknown", "command_line_unreadable");
  if (leaves.length === 1) return resumeFoundOf(leaves[0], endpoint);
  return outcome("conflict", "resume_processes_conflict");
}

/**
 * The single native resume of the session, carried as the process that an observation of that very process may take over
 * as. It has the shape the Claude rules use, so the same verified identity check decides who may take it. The slot stays
 * not free, and nothing here grants identity, listening or ownership: a different observer still reads a conflict.
 */
function resumeFoundOf(
  fact: CodexResumeFact,
  endpoint: string | undefined
): Outcome {
  if (endpoint !== undefined && fact.remote === endpoint) {
    return outcome("online", HOSTED_CLIENT_REASON);
  }
  const resumedBy: ClientProcess = {
    pid: fact.pid,
    startedAt: fact.startedAt,
    sessionId: fact.nativeSessionId,
    status: ""
  };
  return { ...outcome("online", "resume_process_found"), resumedBy };
}

function factsOf(
  binding: SessionBinding,
  sources: PresenceSources,
  now: number
): Facts {
  const owner = binding.owner;
  const hosted = owner.hostGeneration !== undefined;
  const leases = leasesOf(binding, sources);
  const fresh = leases.some((lease) => lease.expiresAt > now);
  const ownerStatus = instanceStatusOf(
    owner.clientPid,
    owner.clientStartedAt,
    sources.hostTable
  );
  const hostedHost = instanceStatusOf(
    sources.hosted?.identity?.pid,
    sources.hosted?.identity?.startedAt,
    sources.hostTable
  );
  return {
    binding,
    sources,
    now,
    sameHost: binding.hostId === sources.hostId,
    tableAvailable: sources.hostTable?.status === "available",
    owner: ownerStatus,
    released: binding.endedAt !== undefined && owner.ownerToken === undefined,
    hosted,
    hostedCurrent:
      hosted && sources.hosted?.generation === owner.hostGeneration,
    hostedHost,
    reserved:
      owner.ownerToken !== undefined &&
      owner.clientStartedAt === undefined &&
      binding.endedAt === undefined,
    reservationValid: !isStale(owner.lastHeartbeatAt ?? owner.reservedAt, now),
    running:
      !hosted &&
      owner.ownerToken !== undefined &&
      owner.lastHeartbeatAt !== undefined &&
      ownerStatus === "alive",
    fresh,
    expired: leases.length > 0 && !fresh,
    delegated: sources.delegatedVerified === true,
    notified: notifiedBy(binding, sources, leases, now)
  };
}

/** A stamp older than the reservation window. A reservation without a stamp is not stale by its clock. */
function isStale(stamp: string | undefined, now: number): boolean {
  if (stamp === undefined) return false;
  return now - Date.parse(stamp) > RESERVATION_TTL_MS;
}

/** The leases of this session on this host, taken from this binding's host instance. */
function leasesOf(
  binding: SessionBinding,
  sources: PresenceSources
): CodexLeaseSource[] {
  return (sources.codexLeases ?? []).filter(
    (lease) =>
      lease.nativeSessionId === binding.nativeSessionId &&
      lease.hostId === sources.hostId &&
      lease.hostPid === binding.owner.clientPid &&
      sameHostInstance(lease, binding)
  );
}

/**
 * A lease identified under another instance of the owner's pid came from a host that is no longer the owner's. A lease
 * whose instance is unknown stays as it was judged before, so only a proven other instance is excluded.
 */
function sameHostInstance(
  lease: CodexLeaseSource,
  binding: SessionBinding
): boolean {
  const { clientStartedAt } = binding.owner;
  if (lease.hostStartedAt === undefined || clientStartedAt === undefined) {
    return true;
  }
  return lease.hostStartedAt === clientStartedAt;
}

/**
 * A process instance, judged by its pid and start instant in a readable table. A row whose start is missing cannot be
 * compared, so it is undetermined. A pid absent from a readable table is gone, and a pid with another start is a reused
 * pid, which is also gone.
 */
function instanceStatusOf(
  pid: number | undefined,
  startedAt: number | undefined,
  table: ProcessTableRead | undefined
): HostStatus {
  if (table === undefined || table.status !== "available") {
    return "undetermined";
  }
  if (pid === undefined || startedAt === undefined) return "undetermined";
  const row = table.rows.find((candidate) => candidate.pid === pid);
  if (row === undefined) return "gone";
  if (row.startedAt === undefined) return "undetermined";
  return row.startedAt === startedAt ? "alive" : "gone";
}
