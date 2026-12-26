/**
 * The full text of each session reason that the sessions menu names. It is split from the row component to keep that
 * module in its line budget. Every text is also a catalog key, so a reason's label is found in the translation file.
 */
export const REASON_LABELS: Record<string, string> = {
  no_binding: "No session has been linked to this thread yet.",
  other_host: "The linked session belongs to another host.",
  agents_unavailable: "The Claude Code process list is unavailable.",
  two_processes: "Two Claude Code processes share the linked session.",
  reservation_active: "A launch is reserved and waiting for its client.",
  owner_listed: "The linked session is running.",
  session_changed: "The linked process now runs a different session.",
  session_resumed: "The linked session was resumed in a new process.",
  identity_unproven: "The linked session could not be matched to a process.",
  reservation_expired: "The reservation expired before a client claimed it.",
  reservation_unproven: "The reservation cannot be confirmed yet.",
  released: "The session was released and its process is gone.",
  released_unproven:
    "The session was released, but the process list cannot confirm it ended.",
  owner_absent: "The linked process is no longer running.",
  lease_alive_unlisted:
    "A live client holds this session, but the process list does not show it.",
  no_proof: "There is no live evidence for this session.",
  recorded_conflict: "A conflicting session was recorded and is still running.",
  registry_invalid: "The session registry is invalid, so the state is unknown.",
  resume_process_found: "A Codex process was started to resume this session.",
  resume_hosted_client: "A Codex client of this host resumes this session.",
  resume_processes_conflict:
    "Two Codex processes were started to resume this session. Neither is adopted.",
  command_line_unreadable:
    "The command lines of the Codex processes could not be read, so the session stays unknown.",
  table_unavailable:
    "The process table could not be read, so the session state is unknown.",
  host_unproven:
    "The Codex host process could not be verified for this session.",
  host_gone: "The Codex host process is no longer running.",
  hosted_generation_stale:
    "The session was linked to an earlier Codex host, which is no longer running.",
  reservation_expired_unproven:
    "The reservation expired, and no process confirms the session.",
  turn_running: "The mARC daemon is running a turn in this session.",
  listening_hosted: "The session listens through the mARC daemon's Codex host.",
  listening_queue:
    "The session is open in a terminal and gets its mentions from the mARC daemon through the Codex queue.",
  hosted_idle:
    "The session runs on the mARC daemon's Codex host, and it is idle.",
  notified:
    "A mention was handed to this session; it counts as busy until its next mARC call.",
  listening_delegated:
    "A verified listener of this session is waiting for mentions.",
  identified_call_fresh:
    "A mARC call from this session arrived in the last 45 seconds.",
  lease_expired_host_alive:
    "The last mARC call from this session is older than 45 seconds, while its Codex process is still running.",
  idle_no_call: "Idle, with no recent mARC call and no verified listener."
};

/** The full text of a session reason, for a notice that names it. Undefined when the labels do not name the reason. */
export function reasonTextOf(reason: string | undefined): string | undefined {
  if (reason === undefined) return undefined;
  return REASON_LABELS[reason];
}
