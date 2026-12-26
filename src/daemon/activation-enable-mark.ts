import type { ChatMessage, WorkspaceInfo } from "../core/types.js";
import {
  readThreadPolicy,
  type ThreadPolicyRead
} from "../core/activation-policy-store.js";
import {
  advanceFloor,
  isPending,
  transitionRecord
} from "../core/activation-supervision-records.js";
import type {
  SupervisionRecord,
  SupervisionState
} from "../core/activation-supervision-types.js";
import type { FixedStage } from "../core/activation-stages.js";
import { messagesOfThreadInWorkspace } from "../core/threads.js";
import {
  activityAfterSave,
  type AuthorizationPin
} from "./activation-activity.js";
import type { EnableMark, ThreadActivity } from "./activation-file.js";
import type {
  ThreadFile,
  ThreadScope,
  ThreadStep,
  ThreadStore
} from "./thread-store.js";

/**
 * The enable mark keeps the mentions made while the policy was off, or before it was first enabled, from
 * becoming cards. A message is placed by its position in CHAT.md when the mark's message and the message are
 * both listed. When either is not listed, the canonical instant decides. Losing the mark therefore never
 * revives an old mention.
 */

/** The fields of a message that the mark reads. */
export type Stamped = Pick<ChatMessage, "id" | "timestamp">;

/** The reason a pending card gets when the enable mark expires it. */
export const BEFORE_ENABLE = "before_enable";

function positionOf(
  messages: readonly Stamped[],
  messageId: string | undefined
): number | undefined {
  if (messageId === undefined) return undefined;
  const index = messages.findIndex((message) => message.id === messageId);
  return index === -1 ? undefined : index;
}

/**
 * Fails closed: a timestamp that does not parse counts as at or before the mark, so it cannot turn an old
 * mention into a card.
 */
function atOrBeforeInstant(timestamp: string, at: string): boolean {
  return !(Date.parse(timestamp) > Date.parse(at));
}

/** True when the message was written at or before the mark. */
export function isAtOrBeforeMark(
  messages: readonly Stamped[],
  mark: EnableMark,
  message: Stamped
): boolean {
  const markPosition = positionOf(messages, mark.messageId);
  const position = positionOf(messages, message.id);
  if (markPosition === undefined || position === undefined) {
    return atOrBeforeInstant(message.timestamp, mark.at);
  }
  return position <= markPosition;
}

/**
 * The items whose message was written after the mark. Without a mark every item counts, as it did before
 * the mark existed.
 */
export function afterEnableMark<T extends { message: Stamped }>(
  items: readonly T[],
  messages: readonly Stamped[],
  activation: ThreadActivity | undefined
): T[] {
  const mark = activation?.enabledThrough;
  if (mark === undefined) return [...items];
  return items.filter(
    (item) => !isAtOrBeforeMark(messages, mark, item.message)
  );
}

/** A pending card of a mention at or before the mark expires. Any other card is returned unchanged. */
function expiredIfBefore(
  record: SupervisionRecord,
  messages: readonly Stamped[],
  mark: EnableMark
): SupervisionRecord {
  if (!isPending(record.status)) return record;
  const message = { id: record.messageId, timestamp: record.messageAt };
  if (!isAtOrBeforeMark(messages, mark, message)) return record;
  return (
    transitionRecord(record, "expired", { reason: BEFORE_ENABLE }) ?? record
  );
}

/**
 * Expires the pending cards of the mentions at or before the mark. Each expired card moves its recipient's
 * floor, as any settled card does, so a later pass never recreates it. The other cards stay as they are.
 */
export function expirePendingBeforeMark(
  state: SupervisionState,
  messages: readonly Stamped[],
  mark: EnableMark
): SupervisionState {
  const records = state.records.map((record) =>
    expiredIfBefore(record, messages, mark)
  );
  const changed = records.filter(
    (record, index) => record !== state.records[index]
  );
  if (changed.length === 0) return state;
  const floors = changed.reduce(
    (current, record) => advanceFloor(current, record),
    state.floors
  );
  return { records, floors };
}

/** What a save of the policy needs: the thread's file as it was, and the authorization it pins. */
export type SaveInput = {
  file: ThreadFile;
  threadId: string;
  pin: AuthorizationPin;
  stage: FixedStage;
  now: string;
  /**
   * The workspace whose CHAT.md and policy file the mark reads. Without it no message is read and the policy
   * file is not consulted.
   */
  workspace: WorkspaceInfo | undefined;
};

type SaveStep = { mark?: EnableMark; supervision?: SupervisionState };

/** A save of a policy that was on: the mark stays as it was, and no card is touched. */
async function keepStep(input: SaveInput): Promise<SaveStep> {
  return { mark: input.file.activation?.enabledThrough };
}

/** A save that switches the policy on: a new mark, and the pending cards at or before it expire. */
async function switchOnStep(input: SaveInput): Promise<SaveStep> {
  const messages = await messagesOf(input);
  const mark = markAt(messages, input.now);
  const supervision = input.file.supervision;
  if (supervision === undefined) return { mark };
  return {
    mark,
    supervision: expirePendingBeforeMark(supervision, messages, mark)
  };
}

/** Keyed by whether the policy was on before the save, as the pause transitions are. */
const SAVE_STEPS: Record<string, (input: SaveInput) => Promise<SaveStep>> = {
  true: keepStep,
  false: switchOnStep
};

/**
 * The file of an authorized save, decided inside the thread's queue. The policy is on after it, and the mark
 * is the one this save made or the one the enabled policy already had.
 */
export async function fileAfterSave(input: SaveInput): Promise<ThreadFile> {
  const wasEnabled = await wasEnabledOf(input);
  const step = await SAVE_STEPS[String(wasEnabled)](input);
  const activation = activityAfterSave(
    input.file.activation,
    input.pin,
    input.stage,
    step.mark
  );
  const file: ThreadFile = { ...input.file, activation };
  if (step.supervision === undefined) return file;
  return { ...file, supervision: step.supervision };
}

/**
 * Whether the policy was on before this save. The flag of the thread file decides when it is recorded. A file
 * written before the flag existed is read from the policy file.
 */
async function wasEnabledOf(input: SaveInput): Promise<boolean> {
  const flag = input.file.activation?.enabled;
  if (flag !== undefined) return flag;
  if (input.workspace === undefined) return false;
  const read = await readThreadPolicy(input.workspace, input.threadId);
  return enabledOnDisk(read);
}

/** A policy file that is not valid counts as off, so the enable marks the thread and expires the cards before it. */
function enabledOnDisk(read: ThreadPolicyRead): boolean {
  if (read.status === "ready") return read.policy.enabled;
  if (read.status === "outdated") return read.enabled;
  return false;
}

async function messagesOf(input: SaveInput): Promise<ChatMessage[]> {
  if (input.workspace === undefined) return [];
  return messagesOfThreadInWorkspace(input.workspace, input.threadId);
}

/** The mark of an enable: the last message of CHAT.md at that moment, and the instant. A thread without messages has no message id. */
function markAt(messages: readonly ChatMessage[], at: string): EnableMark {
  const last = messages[messages.length - 1];
  if (last === undefined) return { at };
  return { messageId: last.id, at };
}

/**
 * The step of a switch-off, run inside the thread's queue. It records only the flag: the pin, the stages, the
 * approvals and the mark stay as they are. A thread without an activation, or one already off, is not written.
 */
function disableStep(file: ThreadFile): ThreadStep<void> {
  const activation = file.activation;
  if (activation === undefined || activation.enabled === false) {
    return { value: undefined };
  }
  return {
    value: undefined,
    file: { ...file, activation: { ...activation, enabled: false } }
  };
}

/**
 * A switch-off is recorded even when the thread file is lost or invalid: the policy file is the switch that
 * stops activations, and that write does not depend on this record. A closed thread is refused by the route.
 */
export async function disableThreadIn(
  threads: ThreadStore,
  scope: ThreadScope
): Promise<void> {
  await threads.update<void>(scope, disableStep);
}
