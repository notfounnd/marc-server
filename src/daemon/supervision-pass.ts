import { judgeSupervision } from "../core/activation-supervision.js";
import { repliedAfter } from "../core/activation-supervision-replies.js";
import {
  advanceFloor,
  belowFloor,
  expireState,
  expiresAtFor,
  findRecord,
  isPending,
  pruneSupervision,
  transitionRecord,
  upsertRecord
} from "../core/activation-supervision-records.js";
import type {
  SlotFacts,
  SupervisionRecord,
  SupervisionState,
  SupervisionVerdict
} from "../core/activation-supervision-types.js";
import type { FixedStage } from "../core/activation-stages.js";
import { slotKey } from "../core/session-slots.js";
import { mentionsProfile } from "../core/thread-mentions.js";
import type { ChatMessage, WorkspaceInfo } from "../core/types.js";
import { afterEnableMark } from "./activation-enable-mark.js";
import { readQueueFacts, type QueueFacts } from "./activation-queue-facts.js";
import { judgeInQueue } from "./activation-reservation-store.js";
import type { CardRef } from "./supervision-start.js";
import type { ActivationServices } from "./activation-views.js";
import { scopeOf } from "./activation-views.js";
import type { ThreadFile } from "./thread-store.js";
import type { SessionServices } from "./session-views.js";
import {
  CHECKING_SESSIONS,
  holderOf,
  inGraceAt,
  slotFactsOf,
  slotOf,
  supportedArchitectsOf
} from "./supervision-facts.js";
import type { SupervisionOptions } from "./supervision-runner.js";
import { hostedCardsOf, type HostedCard } from "./supervision-hosted-cards.js";
import { autoCardsOf, revisionOf } from "./supervision-auto-cards.js";

/** The request a verdict is judged with. It is never written, so its run id only names the judgment. */
const VERDICT_RUN = "verdict";

export type PassInput = {
  services: ActivationServices;
  sessions: SessionServices;
  options: SupervisionOptions;
  workspace: WorkspaceInfo;
  threadId: string;
};

/** Changed means the thread's supervision state was written. Closed or unreadable threads are unchanged. */
export type PassOutcome = "changed" | "unchanged";

/**
 * What a pass hands the service: the outcome, the awaiting cards whose architect already holds a valid
 * approval in this thread, and the pairs a hosted Codex session may receive. Both kinds start outside the
 * pass, through the queue; a hosted pair has no card yet, so the pass never writes one for it.
 */
export type PassResult = {
  outcome: PassOutcome;
  autoCards: CardRef[];
  hostedCards: HostedCard[];
};

const NO_PASS: PassResult = {
  outcome: "unchanged",
  autoCards: [],
  hostedCards: []
};

/** The state a pass judged, and the hosted candidates it found on the way. */
type Judgment = { state: SupervisionState; hostedCards: HostedCard[] };

/** A verdict with the slot facts it was judged on. The short-circuit rows judge no slot, so they carry none. */
type Judged = { verdict: SupervisionVerdict; slot?: SlotFacts };

/** One mention and one architect it names, the unit a pass judges. */
type Pair = { message: ChatMessage; recipient: string };

export const EMPTY_SUPERVISION: SupervisionState = { records: [], floors: {} };

export function supervisionOf(file: ThreadFile): SupervisionState {
  return file.supervision ?? EMPTY_SUPERVISION;
}

/**
 * One pass over a thread: every mention of a supported architect is judged inside a single queue step,
 * and only the cards change. Nothing is written to the reservations, so a verdict never debits a cycle.
 * A thread that is not enabled, or whose policy is not ready, is left alone.
 */
export async function runSupervisionPass(
  input: PassInput
): Promise<PassResult> {
  const result = await input.services.threads.update<PassResult>(
    scopeOf(input.workspace, input.threadId),
    async (file) => {
      const facts = await readQueueFacts(
        input.services,
        input.workspace,
        input.threadId
      );
      const ttlMinutes = pendingTtlOf(facts);
      if (ttlMinutes === undefined) return { value: NO_PASS };
      const recipients = await supportedArchitectsOf(input.workspace);
      const pairs = afterEnableMark(
        mentionPairs(facts.messages, recipients),
        facts.messages,
        file.activation
      );
      // Due cards expire before any judgment reads them, so a start never sees a card past its deadline.
      const current = expireState(supervisionOf(file), input.options.now());
      const { state: next, hostedCards } = await judgePairs(
        input,
        facts,
        file,
        current,
        pairs,
        ttlMinutes
      );
      const autoCards = autoCardsOf(next, file.activation, revisionOf(facts));
      // The judgment rebuilds the state even when no record changes, so the content decides.
      const unchanged =
        JSON.stringify(next) === JSON.stringify(supervisionOf(file));
      const outcome: PassOutcome = unchanged ? "unchanged" : "changed";
      if (unchanged) return { value: { outcome, autoCards, hostedCards } };
      return {
        value: { outcome, autoCards, hostedCards },
        file: { ...file, supervision: next }
      };
    }
  );
  if (result.status !== "done") return NO_PASS;
  return result.value;
}

/** The pending TTL of a ready and enabled policy. Anything else answers undefined: no card is judged. */
function pendingTtlOf(facts: QueueFacts): number | undefined {
  if (!facts.enabled) return undefined;
  if (facts.policy.status !== "ready") return undefined;
  return facts.policy.policy.pendingTtlMinutes;
}

/** Mentions that name a supported architect, excluding the architect's own message. */
function mentionPairs(
  messages: readonly ChatMessage[],
  recipients: readonly string[]
): Pair[] {
  return messages.flatMap((message) =>
    recipients
      .filter(
        (recipient) =>
          recipient !== message.agentId &&
          mentionsProfile(message.body, recipient)
      )
      .map((recipient) => ({ message, recipient }))
  );
}

async function judgePairs(
  input: PassInput,
  facts: QueueFacts,
  file: ThreadFile,
  start: SupervisionState,
  pairs: readonly Pair[],
  ttlMinutes: number
): Promise<Judgment> {
  let state = start;
  const hostedCards: HostedCard[] = [];
  for (const pair of pairs) {
    const judged = await judgePair(input, facts, file, state, pair, ttlMinutes);
    state = judged.state;
    hostedCards.push(...judged.hostedCards);
  }
  return { state, hostedCards };
}

async function judgePair(
  input: PassInput,
  facts: QueueFacts,
  file: ThreadFile,
  state: SupervisionState,
  pair: Pair,
  ttlMinutes: number
): Promise<Judgment> {
  const { message, recipient } = pair;
  const existing = findRecord(state.records, message.id, recipient);
  const decision = judgeInQueue(facts, file, {
    messageId: message.id,
    recipient,
    holder: holderOf(message.id, recipient),
    runId: VERDICT_RUN
  });
  const binding =
    file.slots[slotKey(slotOf(input.workspace, input.threadId, recipient))];
  const deferred =
    inGraceAt(input.options, input.options.now()) &&
    binding !== undefined &&
    decision.status === "granted" &&
    (existing === undefined || isPending(existing.status));
  const judged = await verdictOf({
    input,
    file,
    binding,
    existing,
    pair,
    replied: repliedAfter(
      facts.messages,
      pair.message,
      pair.recipient,
      file.reservations ?? []
    ),
    granted: decision,
    deferred,
    floor: state.floors[recipient]
  });
  return {
    state: applyVerdict(state, {
      verdict: judged.verdict,
      existing,
      pair,
      stage: decision.stage,
      now: input.options.now(),
      ttlMinutes
    }),
    hostedCards: hostedCardsOf({
      verdict: judged.verdict,
      slot: judged.slot,
      existing,
      granted: decision.status === "granted",
      messageId: message.id,
      messageAt: message.timestamp,
      recipient,
      floor: state.floors[recipient],
      stage: decision.stage,
      ttlMinutes
    })
  };
}

type VerdictInput = {
  input: PassInput;
  file: ThreadFile;
  binding: ThreadFile["slots"][string] | undefined;
  existing: SupervisionRecord | undefined;
  pair: Pair;
  replied: boolean;
  granted: { status: "granted" | "held" | "refused"; reason?: string };
  deferred: boolean;
  floor: string | undefined;
};

/**
 * The verdict of one pair, by dispatch: a reply comes first, then a presence-dependent card in the grace
 * window, and otherwise the slot table of the supervision judgment.
 */
async function verdictOf(context: VerdictInput): Promise<Judged> {
  if (context.replied) return { verdict: repliedVerdict(context.existing) };
  if (context.deferred) return { verdict: checkingVerdict(context) };
  const slot = await slotFactsOf(
    context.input.sessions,
    context.input.workspace,
    context.binding,
    context.file
  );
  const verdict = judgeSupervision({
    reservation: {
      status: context.granted.status,
      reason: context.granted.reason
    },
    slot,
    existing: context.existing,
    messageAt: context.pair.message.timestamp,
    floor: context.floor
  });
  return { verdict, slot };
}

/** A pending card of a mention the recipient answered is superseded. Anything else needs no card. */
function repliedVerdict(
  existing: SupervisionRecord | undefined
): SupervisionVerdict {
  if (existing !== undefined && isPending(existing.status)) {
    return { action: "update", status: "superseded", reason: "replied" };
  }
  return { action: "none", reason: "replied" };
}

/** Inside the grace window a presence-dependent card waits for "checking_sessions", with the same write rule. */
function checkingVerdict(context: VerdictInput): SupervisionVerdict {
  const { existing, pair, floor } = context;
  if (existing !== undefined) {
    return { action: "update", status: "waiting", reason: CHECKING_SESSIONS };
  }
  if (belowFloor(pair.message.timestamp, floor)) {
    return { action: "none", reason: "below_floor" };
  }
  return { action: "create", status: "waiting", reason: CHECKING_SESSIONS };
}

type ApplyInput = {
  verdict: SupervisionVerdict;
  existing: SupervisionRecord | undefined;
  pair: Pair;
  stage: FixedStage;
  now: string;
  ttlMinutes: number;
};

function applyVerdict(
  state: SupervisionState,
  input: ApplyInput
): SupervisionState {
  const card = cardOf(input);
  if (card === undefined) return state;
  return pruneSupervision({
    records: upsertRecord(state.records, card),
    floors: advanceFloor(state.floors, card)
  });
}

/** The card a verdict writes. An existing card changes by an allowed transition only; a new one is born waiting or awaiting. */
function cardOf(input: ApplyInput): SupervisionRecord | undefined {
  const { verdict, existing } = input;
  if (verdict.action === "none") return undefined;
  if (existing !== undefined) {
    return transitionRecord(existing, verdict.status, {
      reason: verdict.reason
    });
  }
  const { pair, stage, now, ttlMinutes } = input;
  return {
    messageId: pair.message.id,
    messageAt: pair.message.timestamp,
    recipient: pair.recipient,
    stage,
    status: verdict.status,
    ...(verdict.reason === undefined ? {} : { reason: verdict.reason }),
    createdAt: now,
    expiresAt: expiresAtFor(now, ttlMinutes),
    attempt: 0
  };
}
