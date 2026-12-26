import {
  isPending,
  transitionRecord
} from "../core/activation-supervision-records.js";
import type { SupervisionRecord } from "../core/activation-supervision-types.js";
import type { ThreadFile } from "./thread-store.js";

/**
 * Judges, inside the queue step of a grant, whether the grant's delegated waiter is listening by the strict
 * evidence. Only a delegated route passes it.
 */
export type ListeningCheck = (file: ThreadFile) => Promise<boolean>;

/** A grant whose delegated waiter identity is verified. Only such a grant can answer a card by listening. */
export function delegatedGrantOf(
  decision: { status: string },
  verdict: { check: string; delegated: boolean } | undefined
): boolean {
  if (decision.status !== "granted") return false;
  if (verdict?.delegated !== true) return false;
  return verdict.check === "verified";
}

/**
 * The write of a grant, with the cards it answers. A delegated grant whose waiter is listening by the strict
 * evidence supersedes the pending card of the same mention and recipient in this same write. The grant already
 * holds the debit, so this adds no cycle and opens no turn. Any other grant returns the write unchanged.
 */
export async function listeningAnswered(
  written: ThreadFile | undefined,
  request: { messageId: string; recipient: string },
  delegated: boolean,
  listening: ListeningCheck | undefined
): Promise<ThreadFile | undefined> {
  if (written === undefined) return undefined;
  if (listening === undefined) return written;
  if (!delegated) return written;
  if (!(await listening(written))) return written;
  return supersedeListeningCards(written, request.messageId, request.recipient);
}

/**
 * Supersedes the pending cards of one mention and recipient with the listening reason. Only a waiting or an
 * awaiting card changes. A starting, running or settled card is left as it is, and a file without cards is kept.
 */
function supersedeListeningCards(
  file: ThreadFile,
  messageId: string,
  recipient: string
): ThreadFile {
  const state = file.supervision;
  if (state === undefined) return file;
  const records = state.records.map((record) =>
    listeningCardOf(record, messageId, recipient)
  );
  return { ...file, supervision: { ...state, records } };
}

function listeningCardOf(
  record: SupervisionRecord,
  messageId: string,
  recipient: string
): SupervisionRecord {
  if (record.messageId !== messageId) return record;
  if (record.recipient !== recipient) return record;
  if (!isPending(record.status)) return record;
  return (
    transitionRecord(record, "superseded", { reason: "listening" }) ?? record
  );
}
