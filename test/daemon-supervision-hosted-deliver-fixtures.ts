import type { HostedCard } from "../src/daemon/supervision-hosted-cards.js";
import type { ReservationDecision } from "../src/core/activation-reservation-types.js";
import type {
  SlotFacts,
  SupervisionRecord
} from "../src/core/activation-supervision-types.js";
import type {
  HostedDeliveryAnswer,
  HostedListeningPort
} from "../src/core/codex-host-listening.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { ChatMessage } from "../src/core/types.js";
import type { QueueFacts } from "../src/daemon/activation-queue-facts.js";
import type { TurnTimeoutRead } from "../src/daemon/activation-turn-timeout-ledger.js";
import { HOSTED_REASON } from "../src/daemon/supervision-hosted-deliver.js";
import type { HostedStart } from "../src/daemon/supervision-hosted-start.js";
import { supervisionOf } from "../src/daemon/supervision-pass.js";
import type {
  TurnHost,
  TurnScope
} from "../src/daemon/supervision-turn-steps.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

export const ROOT = "C:\\Projetos\\fixture";
export const THREAD_ID = "thread-1";
export const WORKSPACE_ID = "ws-1";
/** The Codex native id of the recipient's session. The port must receive this id, never the mARC thread id. */
export const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a7d";
export const ARCHITECT = "codex-architect";
export const MESSAGE_ID = "message-1";
export const MESSAGE_AT = "2026-11-17T10:00:00.000Z";
export const NOW = "2026-11-17T12:00:00.000Z";
export const RUN_ID = "run-1";
export const RUN_ID_2 = "run-2";
export const PROMPT = "Hosted prompt for message-1";
export const CARD: HostedCard = {
  messageId: MESSAGE_ID,
  recipient: ARCHITECT,
  stage: "planning",
  ttlMinutes: 60
};
export const SCOPE = {
  workspace: { id: WORKSPACE_ID, rootPath: ROOT },
  threadId: THREAD_ID
} as unknown as TurnScope;
export const CLOCK = { now: () => Date.parse(NOW) };

/** The recipient's slot, keyed as the delivery reads it from the thread file. */
export const SLOT = slotKey({
  workspaceId: WORKSPACE_ID,
  threadId: THREAD_ID,
  profile: ARCHITECT
});
/** A slot bound to the native session, the case the delivery must use. */
export const BOUND = {
  workspaceId: WORKSPACE_ID,
  threadId: THREAD_ID,
  profile: ARCHITECT,
  client: "codex",
  nativeSessionId: NATIVE
} as unknown as SessionBinding;
/** A slot whose native id is still a marker, so the delivery has no id to use. */
export const PENDING: SessionBinding = {
  ...BOUND,
  nativeSessionPending: true
};

type ReadyPolicy = Extract<QueueFacts["policy"], { status: "ready" }>;

const READY_POLICY = {
  revision: "r1",
  pendingTtlMinutes: 60,
  attemptCap: 2
} as ReadyPolicy["policy"];

export const READY_FACTS: QueueFacts = {
  policy: { status: "ready", policy: READY_POLICY },
  enabled: true,
  paused: false,
  cycles: { status: "authorized", cyclesPerStage: 3 },
  cyclesPerStage: 3,
  floor: {} as QueueFacts["floor"],
  messages: [{ id: MESSAGE_ID, timestamp: MESSAGE_AT } as ChatMessage],
  architects: new Set([ARCHITECT])
};

export const LISTENING = { hostedListening: true, sameHost: true } as SlotFacts;

export const AUTHORIZED = {
  status: "authorized",
  turnTimeoutMinutes: 5
} as TurnTimeoutRead;

export const GRANTED: ReservationDecision = {
  status: "granted",
  stage: "planning",
  write: true,
  records: [],
  debit: 1
};

export const STARTING: SupervisionRecord = {
  messageId: MESSAGE_ID,
  messageAt: MESSAGE_AT,
  recipient: ARCHITECT,
  stage: "planning",
  status: "starting",
  createdAt: NOW,
  expiresAt: NOW,
  attempt: 1,
  runId: RUN_ID,
  turn: {
    generation: 1,
    mode: "resume",
    fingerprint: "fingerprint-1",
    continuation: false,
    hosted: true
  }
};

export type DeliverCall = Record<
  "root" | "nativeSessionId" | "text" | "runId",
  string
>;

export type EndView = Record<
  "status" | "reason" | "detail",
  string | undefined
>;

export const ACCEPT = async (): Promise<HostedDeliveryAnswer> => ({
  status: "accepted",
  runId: RUN_ID,
  nativeSessionId: NATIVE,
  state: "inProgress"
});

export const REFUSE = async (): Promise<HostedDeliveryAnswer> => ({
  status: "refused",
  reason: "The thread is busy"
});

export const THROW = async (): Promise<HostedDeliveryAnswer> => {
  throw new Error("socket closed");
};

export const SENT: DeliverCall = {
  root: ROOT,
  nativeSessionId: NATIVE,
  text: PROMPT,
  runId: RUN_ID
};

export const DONE: EndView = {
  status: "done",
  reason: undefined,
  detail: undefined
};

export const UNAVAILABLE: EndView = {
  status: "failed",
  reason: HOSTED_REASON.unavailable,
  detail:
    "The daemon could not hand the message to the Codex session, so it was not sent again."
};

export function deliveringWith(answer: () => Promise<HostedDeliveryAnswer>) {
  return (calls: DeliverCall[]): HostedListeningPort => ({
    channelOf: () => ({ linked: true, subscribed: true }),
    generationOf: () => 1,
    deliver: async (root, nativeSessionId, text, runId) => {
      calls.push({ root, nativeSessionId, text, runId });
      return answer();
    }
  });
}

export const SILENT = (_calls: DeliverCall[]): HostedListeningPort => ({
  channelOf: () => ({ linked: true, subscribed: true }),
  generationOf: () => 1
});

export function fileWith(
  records: SupervisionRecord[],
  bindings: SessionBinding[] = []
): ThreadFile {
  return {
    slots: Object.fromEntries(bindings.map((binding) => [SLOT, binding])),
    supervision: { records, floors: {} }
  } as unknown as ThreadFile;
}

/** A thread store that applies each step to its file, as the queue does, and keeps the last file. */
export function storeOf(file: ThreadFile) {
  const store = { file };
  const services = {
    threads: {
      update: async (
        _scope: unknown,
        step: (current: ThreadFile) => unknown
      ) => {
        const result = (await step(store.file)) as {
          value: unknown;
          file?: ThreadFile;
        };
        store.file = result.file ?? store.file;
        return { status: "done" as const, value: result.value };
      }
    }
  };
  return { store, services };
}

export function hostOf(services: unknown, port: HostedListeningPort): TurnHost {
  return {
    services,
    sessions: { hosted: port },
    now: () => NOW
  } as unknown as TurnHost;
}

export function endOf(file: ThreadFile): EndView {
  const card = supervisionOf(file).records.find(
    (candidate) => candidate.messageId === MESSAGE_ID
  );
  return {
    status: card?.status,
    reason: card?.reason,
    detail: card?.outcome?.detail
  };
}

export function startOf(file: ThreadFile, runId: string): HostedStart {
  return {
    card: CARD,
    file,
    facts: READY_FACTS,
    slot: LISTENING,
    turn: AUTHORIZED,
    generation: 1,
    graced: false,
    runId,
    now: NOW
  };
}
