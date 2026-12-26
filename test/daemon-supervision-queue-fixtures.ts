import type { ReservationDecision } from "../src/core/activation-reservation-types.js";
import type {
  SlotFacts,
  SupervisionFacts,
  SupervisionRecord,
  SupervisionVerdict
} from "../src/core/activation-supervision-types.js";
import type { QueueListeningPort } from "../src/core/codex-queue-port.js";
import type { HostedJudgment } from "../src/daemon/supervision-hosted-cards.js";
import { deliverHosted } from "../src/daemon/supervision-hosted-deliver.js";
import type {
  HostedDeps,
  HostedStart
} from "../src/daemon/supervision-hosted-start.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  ACCEPT,
  ARCHITECT,
  AUTHORIZED,
  CARD,
  MESSAGE_AT,
  MESSAGE_ID,
  NOW,
  PROMPT,
  READY_FACTS,
  RUN_ID,
  SCOPE,
  deliveringWith,
  endOf,
  hostOf,
  storeOf,
  type DeliverCall,
  type EndView
} from "./daemon-supervision-hosted-deliver-fixtures.js";

/** Shared fixtures of the queue pass tests: the slots, the judgments and the queue delivery of one card. */
export const LATER = "2026-11-17T13:00:00.000Z";
const GRANTED: ReservationDecision = {
  status: "granted",
  stage: "planning",
  write: true,
  records: [],
  debit: 1
} as ReservationDecision;
export const DEPS: HostedDeps = { judge: () => GRANTED, apply: (file) => file };

/** A TUI open without remote, its owner alive in the table, and no busy turn. */
export const QUEUE_SLOT = {
  state: "online",
  sameHost: true,
  identityVerified: true,
  queueListening: true,
  details: { busy: false, listening: true }
} as SlotFacts;
/** The same TUI while a turn runs in it. */
export const BUSY_SLOT = {
  ...QUEUE_SLOT,
  details: { busy: true, listening: true }
} as SlotFacts;
/** The TUI closed by its owner: the binding is released and no daemon route reaches it. */
export const CLOSED_SLOT = {
  state: "ended",
  sameHost: true,
  identityVerified: false,
  queueListening: false,
  details: { busy: false, listening: false }
} as SlotFacts;

export type QueueCall = { nativeSessionId: string; text: string };

/** A queue port that records each delivery and answers the given verdict. */
export function queueOf(
  calls: QueueCall[],
  answer: boolean
): QueueListeningPort {
  return {
    deliver: async (_root, nativeSessionId, text) => {
      calls.push({ nativeSessionId, text });
      return answer;
    }
  };
}

export function factsOf(
  slot: SlotFacts,
  reservation: SupervisionFacts["reservation"] = { status: "granted" },
  existing?: SupervisionRecord
): SupervisionFacts {
  return {
    reservation,
    slot,
    existing,
    messageAt: MESSAGE_AT,
    floor: undefined
  };
}

export function judgmentOf(
  existing: SupervisionRecord | undefined,
  verdict: SupervisionVerdict,
  slot: SlotFacts
): HostedJudgment {
  return {
    verdict,
    slot,
    existing,
    granted: true,
    messageId: MESSAGE_ID,
    messageAt: MESSAGE_AT,
    recipient: ARCHITECT,
    floor: undefined,
    stage: "planning",
    ttlMinutes: 60
  };
}

export function recordWith(
  status: SupervisionRecord["status"]
): SupervisionRecord {
  return {
    messageId: MESSAGE_ID,
    messageAt: MESSAGE_AT,
    recipient: ARCHITECT,
    stage: "planning",
    status,
    createdAt: NOW,
    expiresAt: LATER,
    attempt: 0
  };
}

/** The facts a hosted start reads for a queue slot, read at the moment of the start. */
export function startOfSlot(file: ThreadFile, slot: SlotFacts): HostedStart {
  return {
    card: CARD,
    file,
    facts: READY_FACTS,
    slot,
    turn: AUTHORIZED,
    generation: 1,
    graced: false,
    runId: RUN_ID,
    now: NOW
  };
}

/** Delivers the starting card of a file through the queue port, twice, and returns the card's end. */
export async function deliverQueued(
  file: ThreadFile,
  queueCalls: QueueCall[],
  hostedCalls: DeliverCall[]
): Promise<EndView> {
  const { store, services } = storeOf(file);
  const host = hostOf(services, deliveringWith(ACCEPT)(hostedCalls));
  const starting = file.supervision?.records[0] as SupervisionRecord;
  const deps = { prompt: async () => PROMPT, queue: queueOf(queueCalls, true) };
  await deliverHosted(host, SCOPE, starting, deps);
  await deliverHosted(host, SCOPE, starting, deps);
  return endOf(store.file);
}
