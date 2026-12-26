/**
 * The start of mARC's own queued entries on a hosted thread. The App Server holds a thread's queue after one of its turns
 * was interrupted: an entry then starts only when its id is asked to start. So mARC asks for each accepted entry it
 * queued, by its id, after the queue add and after every turn end of the thread. A start the App Server refuses (a turn
 * already running, or an entry it drained already) changes nothing: the delivery stays accepted, and the next turn end
 * asks again. Only the entries of this module's deliveries are ever named, so no other queued entry is touched.
 */
import { readRecord, readString } from "./codex-app-server-types.js";
import type { HostState } from "./codex-host-deliveries.js";
import type { HostLink } from "./codex-host-link.js";

/** The id of the entry a queue add answered with, when the answer carries one. */
export function queuedSubmissionIdOf(answer: unknown): string | undefined {
  return readString(readRecord(readRecord(answer)?.queuedSubmission)?.id);
}

/** Keeps the entry id of a delivery that the App Server accepted. An answer with no id keeps nothing. */
export function keepQueuedId(
  state: HostState,
  runId: string,
  answer: unknown
): void {
  const delivery = state.deliveries.get(runId);
  const id = queuedSubmissionIdOf(answer);
  if (delivery === undefined || id === undefined) return;
  delivery.queuedSubmissionId = id;
}

/**
 * Asks the App Server to start each accepted entry of a thread, oldest first. The ids are read before the first request, so
 * the turn ends that come meanwhile do not change which entries this start asks for.
 */
export async function startQueuedEntries(
  state: HostState,
  link: HostLink | undefined,
  nativeSessionId: string
): Promise<void> {
  if (link === undefined) return;
  const ids = [...state.deliveries.values()]
    .filter(
      (delivery) =>
        delivery.nativeSessionId === nativeSessionId &&
        delivery.state === "accepted"
    )
    .map((delivery) => delivery.queuedSubmissionId)
    .filter((id): id is string => id !== undefined);
  for (const queuedSubmissionId of ids) {
    await startOne(link, nativeSessionId, queuedSubmissionId);
  }
}

/** One start. Its refusal is the App Server's answer and changes nothing on mARC's side. */
async function startOne(
  link: HostLink,
  threadId: string,
  queuedSubmissionId: string
): Promise<void> {
  await link.client
    .request("thread/queue/start", { threadId, queuedSubmissionId })
    .catch(() => undefined);
}
