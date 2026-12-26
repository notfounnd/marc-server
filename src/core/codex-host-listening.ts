/**
 * Whether a hosted Codex session counts as listening, so it has no card. It needs an open link to its host, a
 * subscription to its thread on that link, the workspace policy on, and an owner that runs under the host's current
 * generation. Any missing part leaves the card rule as it is. Nothing here does I/O.
 */
import type { ProcessIdentity } from "./process-table.js";

export type HostedListening = {
  linked: boolean;
  subscribed: boolean;
  policyEnabled: boolean;
  /** The generation the slot's owner runs under. Absent for an owner that is not hosted. */
  ownerGeneration?: number;
  /** The host's current generation, as the registry reports it. */
  hostGeneration: number;
};

export function hostedListeningOf(input: HostedListening): boolean {
  if (!input.linked) return false;
  if (!input.subscribed) return false;
  if (!input.policyEnabled) return false;
  return input.ownerGeneration === input.hostGeneration;
}

/**
 * The App Server's answer to one hosted delivery: accepted with the turn's state, or refused with a readable reason.
 * Accepted means the App Server took the message, not that the agent finished its work.
 */
export type HostedDeliveryAnswer =
  | {
      status: "accepted";
      runId: string;
      nativeSessionId: string;
      state: string;
    }
  | { status: "refused"; reason: string };

/**
 * What the daemon reads of a hosted session's channel: the current generation of its host, and whether the thread is
 * subscribed on a link that is open. The daemon's own registry and controller answer it, never a lease.
 * Every call takes the Codex native session id, the one the App Server knows, never the mARC thread id.
 * It also delivers one text to the hosted thread, keyed by the run id, so a repeated call is idempotent. A port that
 * only reads the listening state leaves delivery out, and a delivery through it is refused with a readable reason.
 */
export type HostedListeningPort = {
  channelOf(
    workspaceRoot: string,
    nativeSessionId: string
  ): { linked: boolean; subscribed: boolean; busy?: boolean };
  generationOf(workspaceRoot: string): number | undefined;
  /** The client URL of the workspace host, which a resume names with --remote. Absent when the port has none. */
  endpointOf?(workspaceRoot: string): string | undefined;
  /**
   * The host's own process, by its pid and start instant, as the daemon's record of the host shows it while it is up.
   * The caller still checks it against the operating system's table, so a reused pid is never the host.
   */
  identityOf?(workspaceRoot: string): Promise<ProcessIdentity | undefined>;
  deliver?(
    workspaceRoot: string,
    nativeSessionId: string,
    text: string,
    runId: string
  ): Promise<HostedDeliveryAnswer>;
};
