/**
 * Records the handoff of a delegated grant made by this very call, in the same queue step that writes the grant. A grant
 * that this call did not make (a replay, a refusal, a grant of an earlier call, a common grant) writes nothing. The
 * marker names the binding's ownership generation and the owner's process, so a session that is not hosted gets it;
 * a hosted session gets none, because its busy fact comes from the host.
 */
import {
  withHandoffMarker,
  type HandoffMarker
} from "../core/activation-handoff.js";
import type { ReservationRequest } from "../core/activation-reservation-types.js";
import type { ThreadFile } from "./thread-store.js";

/**
 * True when this message and recipient already held a grant before the call. A replay, or another run admitted on the
 * same grant, changes the record's run list and may write, but it is not a new grant, so it opens no handoff.
 */
export function alreadyGranted(
  file: ThreadFile,
  request: ReservationRequest
): boolean {
  return (file.reservations ?? []).some(
    (record) =>
      record.messageId === request.messageId &&
      record.recipient === request.recipient &&
      record.status === "granted"
  );
}

export function withHandoffIfDelegated(
  file: ThreadFile | undefined,
  request: ReservationRequest,
  granted: boolean
): ThreadFile | undefined {
  if (file === undefined || !granted) return file;
  return withHandoff(file, request, new Date().toISOString(), Date.now());
}

/** The write itself, with its time given: the pure step that the granted path calls. */
export function withHandoff(
  file: ThreadFile,
  request: ReservationRequest,
  at: string,
  now: number
): ThreadFile {
  const binding = Object.values(file.slots).find(
    (entry) => entry.profile === request.recipient
  );
  if (binding === undefined || binding.nativeSessionId !== request.holder) {
    return file;
  }
  const owner = binding.owner;
  if (
    owner.hostGeneration !== undefined ||
    owner.clientPid === undefined ||
    owner.clientStartedAt === undefined
  ) {
    return file;
  }
  const marker: HandoffMarker = {
    runId: request.runId,
    messageId: request.messageId,
    nativeSessionId: binding.nativeSessionId,
    generation: binding.generation,
    host: { pid: owner.clientPid, startedAt: owner.clientStartedAt },
    at
  };
  return {
    ...file,
    handoffs: withHandoffMarker(file.handoffs, marker, now)
  };
}
