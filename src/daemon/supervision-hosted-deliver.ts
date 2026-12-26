import {
  findRecord,
  pruneSupervision,
  transitionRecord,
  upsertRecord
} from "../core/activation-supervision-records.js";
import type { SupervisionRecord } from "../core/activation-supervision-types.js";
import type {
  HostedDeliveryAnswer,
  HostedListeningPort
} from "../core/codex-host-listening.js";
import {
  QUEUE_REASON,
  type QueueListeningPort
} from "../core/codex-queue-port.js";
import { existingSessionPrompt } from "../core/turn-prompt.js";
import { isStartingRun } from "../core/supervision-turn-recheck.js";
import { slotKey, type SessionBinding } from "../core/session-slots.js";
import { listAgentProfiles } from "../core/workspace.js";
import { readQueueFacts } from "./activation-queue-facts.js";
import { scopeOf } from "./activation-views.js";
import { CODEX_QUEUE_PORT } from "./codex-queue-command.js";
import { slotOf } from "./supervision-facts.js";
import { supervisionOf } from "./supervision-pass.js";
import { hostedPromptInputOf } from "./supervision-turn-helpers.js";
import { adapterOf, authorOf } from "./supervision-turn-second-pass.js";
import {
  authorizedMinutesOf,
  type TurnHost,
  type TurnScope
} from "./supervision-turn-steps.js";
import type { ThreadFile, ThreadStep } from "./thread-store.js";

/** The reasons a hosted delivery records on a card it ends as failed. Each has a readable en-US title. */
export const HOSTED_REASON = {
  refused: "hosted_refused",
  unavailable: "hosted_unavailable"
} as const;

/** How a hosted delivery ends its card: the card in its end state, or undefined when the transition is refused. */
type CardEnd = (card: SupervisionRecord) => SupervisionRecord | undefined;

/** The route of a daemon delivery: the App Server for a hosted session, and the codex queue for a TUI without remote. */
type DeliveryRoute = "hosted" | "queue";

/**
 * The reads and the port of a delivery, injected by the tests. Production reads the thread, the profiles and the time
 * limit, by route, and sends the codex queue through the resolved Codex executable.
 */
export type HostedDeliverDeps = {
  prompt(
    host: TurnHost,
    scope: TurnScope,
    record: SupervisionRecord,
    route: DeliveryRoute
  ): Promise<string | undefined>;
  /** The codex queue of a TUI open without remote. Absent means the queue route has no port, so its card fails. */
  queue?: QueueListeningPort;
};

const PRODUCTION: HostedDeliverDeps = {
  prompt: promptOf,
  queue: CODEX_QUEUE_PORT
};

const ACCEPTED: CardEnd = (card) => {
  const running = transitionRecord(card, "running");
  if (running === undefined) return undefined;
  return transitionRecord(running, "done");
};

const UNAVAILABLE: CardEnd = failedWith(
  HOSTED_REASON.unavailable,
  "The daemon could not hand the message to the Codex session, so it was not sent again."
);

const QUEUE_FAILED: CardEnd = failedWith(
  QUEUE_REASON.unavailable,
  "The Codex queue did not take the message, so it was not sent again."
);

const UNAVAILABLE_OF: Record<DeliveryRoute, CardEnd> = {
  hosted: UNAVAILABLE,
  queue: QUEUE_FAILED
};

/**
 * Delivers a hosted turn's text to the Codex session outside the queue, then ends the card in one queue step:
 * running and done when the session accepts it, failed with a readable reason otherwise. The text goes to the
 * session's native id, read from the recipient's slot, and is sent once, keyed by the run id. A card that is no longer
 * starting is left alone with nothing sent. A slot without a native id ends the card as unavailable, with nothing sent.
 */
export async function deliverHosted(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord,
  deps: HostedDeliverDeps = PRODUCTION
): Promise<void> {
  const runId = record.runId;
  if (runId === undefined) return;
  const starting = await startingOf(host, scope, record);
  if (starting === undefined) return;
  const end = await endOf(host, scope, record, runId, starting, deps);
  await host.services.threads.update<void>(
    scopeOf(scope.workspace, scope.threadId),
    (file) => settleStep(file, record, end)
  );
}

/** The read of a starting card: the native id of the recipient's slot, and the route the card started on. */
type Starting = { nativeSessionId: string | undefined; route: DeliveryRoute };

async function startingOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord
): Promise<Starting | undefined> {
  const result = await host.services.threads.update<Starting | undefined>(
    scopeOf(scope.workspace, scope.threadId),
    (file) => ({ value: startingIn(file, scope, record) })
  );
  return result.status === "done" ? result.value : undefined;
}

function startingIn(
  file: ThreadFile,
  scope: TurnScope,
  record: SupervisionRecord
): Starting | undefined {
  const card = findRecord(
    supervisionOf(file).records,
    record.messageId,
    record.recipient
  );
  if (!isStartingRun(card, record.runId)) return undefined;
  const slot = slotKey(
    slotOf(scope.workspace, scope.threadId, record.recipient)
  );
  return {
    nativeSessionId: nativeIdOf(file.slots[slot]),
    route: routeOf(card)
  };
}

/** The route a card started on, read from its turn mark. A card without the queue mark is a hosted delivery. */
function routeOf(card: SupervisionRecord | undefined): DeliveryRoute {
  return card?.turn?.queue === true ? "queue" : "hosted";
}

/** The Codex id a delivery may use. A slot without a binding, or whose id is still pending, has none. */
function nativeIdOf(binding: SessionBinding | undefined): string | undefined {
  if (binding === undefined) return undefined;
  if (binding.nativeSessionPending === true) return undefined;
  return binding.nativeSessionId;
}

async function endOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord,
  runId: string,
  starting: Starting,
  deps: HostedDeliverDeps
): Promise<CardEnd> {
  const { route, nativeSessionId } = starting;
  if (nativeSessionId === undefined) return UNAVAILABLE_OF[route];
  const text = await preparedOf(host, scope, record, route, deps);
  if (text === undefined) return UNAVAILABLE_OF[route];
  return DELIVERY_OF[route](host, scope, nativeSessionId, text, runId, deps);
}

/** One route's delivery of a text, ending in the card's end. The two routes share the card's end steps. */
type Delivery = (
  host: TurnHost,
  scope: TurnScope,
  nativeSessionId: string,
  text: string,
  runId: string,
  deps: HostedDeliverDeps
) => Promise<CardEnd>;

const DELIVERY_OF: Record<DeliveryRoute, Delivery> = {
  hosted: async (host, scope, nativeSessionId, text, runId) =>
    endOfAnswer(
      await answerOf(host.sessions.hosted, scope, nativeSessionId, text, runId)
    ),
  queue: async (_host, scope, nativeSessionId, text, _runId, deps) =>
    endOfQueue(await queueAnswerOf(deps.queue, scope, nativeSessionId, text))
};

async function preparedOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord,
  route: DeliveryRoute,
  deps: HostedDeliverDeps
): Promise<string | undefined> {
  try {
    return await deps.prompt(host, scope, record, route);
  } catch {
    return undefined;
  }
}

/** The codex queue's answer: true only when its command exited 0. A missing port or a throw is not accepted. */
async function queueAnswerOf(
  port: QueueListeningPort | undefined,
  scope: TurnScope,
  nativeSessionId: string,
  text: string
): Promise<boolean> {
  if (port === undefined) return false;
  try {
    return await port.deliver(scope.workspace.rootPath, nativeSessionId, text);
  } catch {
    return false;
  }
}

function endOfQueue(accepted: boolean): CardEnd {
  if (accepted) return ACCEPTED;
  return QUEUE_FAILED;
}

/** The App Server's answer, or undefined when the channel has no delivery or the delivery threw. */
async function answerOf(
  port: HostedListeningPort | undefined,
  scope: TurnScope,
  nativeSessionId: string,
  text: string,
  runId: string
): Promise<HostedDeliveryAnswer | undefined> {
  if (port?.deliver === undefined) return undefined;
  try {
    return await port.deliver(
      scope.workspace.rootPath,
      nativeSessionId,
      text,
      runId
    );
  } catch {
    return undefined;
  }
}

/** The readiness refusals of the mARC server keep their own Codex reason, so the card names the cause. */
const READINESS_REASON = new Map<string, string>([
  ["required_mcp_failed", "codex_required_mcp_failed"],
  ["capability_missing", "codex_capability_missing"]
]);

function endOfAnswer(answer: HostedDeliveryAnswer | undefined): CardEnd {
  if (answer === undefined) return UNAVAILABLE;
  if (answer.status === "accepted") return ACCEPTED;
  const readiness = READINESS_REASON.get(answer.reason);
  if (readiness !== undefined) return failedWith(readiness, answer.reason);
  return failedWith(HOSTED_REASON.refused, answer.reason);
}

function failedWith(reason: string, detail: string): CardEnd {
  return (card) =>
    transitionRecord(card, "failed", {
      reason,
      outcome: { denials: 0, failure: reason, detail }
    });
}

function settleStep(
  file: ThreadFile,
  record: SupervisionRecord,
  end: CardEnd
): ThreadStep<void> {
  const state = supervisionOf(file);
  const card = findRecord(state.records, record.messageId, record.recipient);
  if (!isStartingRun(card, record.runId)) return { value: undefined };
  const ended = end(card);
  if (ended === undefined) return { value: undefined };
  return {
    value: undefined,
    file: {
      ...file,
      supervision: pruneSupervision({
        records: upsertRecord(state.records, ended),
        floors: state.floors
      })
    }
  };
}

/**
 * The text of a hosted turn, built as the App Server turn builds its prompt: the same reader and the same author. The
 * authorized time limit still gates the delivery. Only an App Server adapter carries a hosted Codex session, so any
 * other client has no text to send.
 */
async function hostedTextOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord
): Promise<string | undefined> {
  const { workspace, threadId } = scope;
  const turn = await host.services.ledger.turnTimeoutState(workspace);
  const minutes = authorizedMinutesOf(turn);
  if (minutes === undefined) return undefined;
  const profile = (await listAgentProfiles(workspace.rootPath)).find(
    (candidate) => candidate.id === record.recipient
  );
  const adapter = adapterOf(profile);
  if (adapter?.kind !== "app_server") return undefined;
  const { messages } = await readQueueFacts(host.services, workspace, threadId);
  return adapter.prompt(
    hostedPromptInputOf({
      threadId,
      recipient: record.recipient,
      messageId: record.messageId,
      author: authorOf(messages, record.messageId),
      continuation: false
    })
  );
}

/** A prompt reader of one route: the text that the route sends, or undefined when it has none. */
type PromptOf = (
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord
) => Promise<string | undefined>;

const PROMPTS: Record<DeliveryRoute, PromptOf> = {
  hosted: hostedTextOf,
  queue: queueTextOf
};

function promptOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord,
  route: DeliveryRoute
): Promise<string | undefined> {
  return PROMPTS[route](host, scope, record);
}

/**
 * The text of a TUI open without remote: the existing-session text of the turn builder, the same one a session that
 * already exists receives. It needs no App Server adapter and no authorized time limit, because the TUI runs its own turn.
 */
async function queueTextOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord
): Promise<string | undefined> {
  const { workspace, threadId } = scope;
  const { messages } = await readQueueFacts(host.services, workspace, threadId);
  return existingSessionPrompt({
    threadId,
    messageId: record.messageId,
    author: authorOf(messages, record.messageId)
  });
}
