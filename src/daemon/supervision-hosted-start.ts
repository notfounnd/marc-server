import {
  belowFloor,
  expireState,
  expiresAtFor,
  findRecord,
  isDue,
  isPending,
  pruneSupervision,
  transitionRecord,
  upsertRecord
} from "../core/activation-supervision-records.js";
import {
  daemonListeningOf,
  deliveryRouteOf
} from "../core/activation-supervision.js";
import type {
  SlotFacts,
  SupervisionRecord
} from "../core/activation-supervision-types.js";
import { slotKey } from "../core/session-slots.js";
import { turnFingerprintOf } from "../core/supervision-turn-recheck.js";
import type { QueueFacts } from "./activation-queue-facts.js";
import { readQueueFacts } from "./activation-queue-facts.js";
import { applyDecision, judgeInQueue } from "./activation-reservation-store.js";
import type { TurnTimeoutRead } from "./activation-turn-timeout-ledger.js";
import { scopeOf } from "./activation-views.js";
import type { ThreadFile, ThreadStep } from "./thread-store.js";
import {
  CHECKING_SESSIONS,
  holderOf,
  inGraceAt,
  refusedWith,
  slotFactsOf,
  slotOf
} from "./supervision-facts.js";
import { supervisionOf } from "./supervision-pass.js";
import { DELIVERY_MARK } from "./supervision-start-rules.js";
import {
  turnRefusalOf,
  type StartContext,
  type StartOutcome
} from "./supervision-start.js";
import { authorizedMinutesOf } from "./supervision-turn-steps.js";
import type { HostedCard } from "./supervision-hosted-cards.js";

/** The facts a hosted start judges. They are read inside the thread's queue, as a queue start reads them. */
export type HostedStart = {
  card: HostedCard;
  file: ThreadFile;
  facts: QueueFacts;
  slot: SlotFacts;
  turn: TurnTimeoutRead;
  /** The generation of the Codex host the binding's owner runs under. */
  generation: number;
  /** True inside the presence grace of a bound slot, where a queue start also waits. */
  graced: boolean;
  runId: string;
  now: string;
};

/** The reservation steps of the hosted start. Production uses the real ones; the tests inject doubles. */
export type HostedDeps = {
  judge: typeof judgeInQueue;
  apply: typeof applyDecision;
};

const RESERVATION: HostedDeps = { judge: judgeInQueue, apply: applyDecision };

/**
 * Starts a delivery to a hosted Codex session inside the queue. It does not judge the slot table and it
 * takes no posse: the session listens on the daemon's channel already. A refusal never leaves a mention
 * without a card: it waits with the refusal's reason, on its pending card or on a new one, so the panel shows
 * why it waits and the next pass tries it again. An accepted start moves the card to starting, once. A settled,
 * starting or running card is never started again.
 */
export function hostedStartOf(
  input: HostedStart,
  deps: HostedDeps = RESERVATION
): ThreadStep<StartOutcome> {
  const { card, file, facts, slot, runId, now } = input;
  const state = supervisionOf(file);
  const existing = findRecord(state.records, card.messageId, card.recipient);
  if (existing !== undefined && isDue(existing, now)) {
    return {
      ...refuse("expired"),
      file: { ...file, supervision: expireState(state, now) }
    };
  }
  if (existing !== undefined && !isPending(existing.status)) {
    return refuse("already_recorded");
  }
  const message = facts.messages.find(
    (candidate) => candidate.id === card.messageId
  );
  const refusal: Refusal = {
    file,
    existing,
    card,
    messageAt: message?.timestamp,
    floor: state.floors[card.recipient],
    now
  };
  if (input.graced) return declined(refusal, CHECKING_SESSIONS);
  if (facts.policy.status !== "ready") {
    return declined(refusal, "policy_not_ready");
  }
  if (!facts.enabled) return declined(refusal, "policy_disabled");
  if (facts.paused) return declined(refusal, "paused");
  if (!daemonListeningOf(slot) || !slot.sameHost) {
    return declined(refusal, "hosted_not_listening");
  }
  if (message === undefined) return refuse("not_found");
  if (belowFloor(message.timestamp, state.floors[card.recipient])) {
    return refuse("below_floor");
  }
  const turnRefusal = turnRefusalOf(input.turn);
  if (turnRefusal !== undefined) return declined(refusal, turnRefusal);
  const turnTimeoutMinutes = authorizedMinutesOf(input.turn);
  if (turnTimeoutMinutes === undefined) {
    return declined(refusal, "turn_timeout_unreadable");
  }
  const decision = deps.judge(facts, file, {
    messageId: card.messageId,
    recipient: card.recipient,
    holder: holderOf(card.messageId, card.recipient),
    runId
  });
  if (decision.status !== "granted") {
    return declined(refusal, decision.reason ?? decision.status);
  }
  const reserved = decision.write ? deps.apply(file, decision) : file;
  const awaiting: SupervisionRecord = {
    messageId: card.messageId,
    messageAt: message.timestamp,
    recipient: card.recipient,
    stage: decision.stage,
    status: "awaiting_confirmation",
    createdAt: existing?.createdAt ?? now,
    expiresAt:
      existing?.expiresAt ??
      expiresAtFor(now, facts.policy.policy.pendingTtlMinutes),
    attempt: 0
  };
  const started = transitionRecord(awaiting, "starting", {
    runId,
    attempt: awaiting.attempt + 1,
    reason: undefined,
    turn: {
      generation: input.generation,
      mode: "resume",
      fingerprint: turnFingerprintOf({
        policy: facts.policy.policy,
        cyclesPerStage: facts.cyclesPerStage,
        turnTimeoutMinutes
      }),
      continuation: false,
      ...DELIVERY_MARK[deliveryRouteOf(slot)]
    }
  });
  if (started === undefined) return refuse("not_startable");
  return {
    value: {
      response: {
        decision: "started",
        runId,
        attempt: started.attempt,
        mode: "resume"
      },
      started
    },
    file: {
      ...reserved,
      supervision: pruneSupervision({
        records: upsertRecord(state.records, started),
        floors: state.floors
      })
    }
  };
}

/** What a refusal writes: the file, the mention's card if any, and what a new waiting card needs. */
type Refusal = {
  file: ThreadFile;
  existing: SupervisionRecord | undefined;
  card: HostedCard;
  messageAt: string | undefined;
  floor: string | undefined;
  now: string;
};

/** Refuses a start and keeps the mention on the panel as a waiting card with the refusal's reason. */
function declined(refusal: Refusal, reason: string): ThreadStep<StartOutcome> {
  const waiting = waitingOf(refusal, reason);
  if (waiting === undefined) return refuse(reason);
  const state = supervisionOf(refusal.file);
  return {
    value: { response: refusedWith(reason) },
    file: {
      ...refusal.file,
      supervision: {
        records: upsertRecord(state.records, waiting),
        floors: state.floors
      }
    }
  };
}

function waitingOf(
  refusal: Refusal,
  reason: string
): SupervisionRecord | undefined {
  const { existing } = refusal;
  if (existing !== undefined) return rewaitOf(existing, reason);
  return newWaitingOf(refusal, reason);
}

/** A pending card waits with the reason. A card that already waits with it is not rewritten. */
function rewaitOf(
  existing: SupervisionRecord,
  reason: string
): SupervisionRecord | undefined {
  if (existing.status === "waiting" && existing.reason === reason) {
    return undefined;
  }
  return transitionRecord(existing, "waiting", { reason });
}

/** A mention without a card gets one only above its floor, with the stage and time-to-live of its pass. */
function newWaitingOf(
  refusal: Refusal,
  reason: string
): SupervisionRecord | undefined {
  const { card, messageAt, floor, now } = refusal;
  if (messageAt === undefined) return undefined;
  if (belowFloor(messageAt, floor)) return undefined;
  return {
    messageId: card.messageId,
    messageAt,
    recipient: card.recipient,
    stage: card.stage,
    status: "waiting",
    reason,
    createdAt: now,
    expiresAt: expiresAtFor(now, card.ttlMinutes),
    attempt: 0
  };
}

/** Reads the hosted facts inside the queue and judges the start. The grace and the time limit wait as in a queue start. */
export async function startHostedIn(
  context: StartContext,
  card: HostedCard
): Promise<StartOutcome> {
  const result = await context.services.threads.update<StartOutcome>(
    scopeOf(context.workspace, context.threadId),
    (file) => hostedStepOf(context, card, file)
  );
  if (result.status === "closed") {
    return { response: refusedWith("thread_closed") };
  }
  if (result.status === "invalid") {
    return { response: refusedWith(result.reason) };
  }
  return result.value;
}

async function hostedStepOf(
  context: StartContext,
  card: HostedCard,
  file: ThreadFile
): Promise<ThreadStep<StartOutcome>> {
  const { workspace, threadId, options } = context;
  const binding =
    file.slots[slotKey(slotOf(workspace, threadId, card.recipient))];
  const facts = await readQueueFacts(context.services, workspace, threadId);
  const slot = await slotFactsOf(context.sessions, workspace, binding, file);
  const now = options.now();
  return hostedStartOf({
    card,
    file,
    facts,
    slot,
    turn: await context.services.ledger.turnTimeoutState(workspace),
    generation: binding?.owner.hostGeneration ?? 0,
    graced: binding !== undefined && inGraceAt(options, now),
    runId: options.newRunId(),
    now
  });
}

function refuse(reason: string): ThreadStep<StartOutcome> {
  return { value: { response: refusedWith(reason) } };
}
