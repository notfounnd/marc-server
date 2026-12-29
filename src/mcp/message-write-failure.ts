import type { MessageStamp } from "../core/activation-reservation-records.js";
import { OperationError } from "../core/operation-error.js";
import type { appendStampedMessageInWorkspace } from "../core/threads.js";
import type {
  ChatMessage,
  MessageInput,
  WorkspaceInfo
} from "../core/types.js";
import { WriteLockTimeoutError } from "../core/write-coordination.js";

/** The stamped write of one post. A test replaces it at the write boundary; production uses the core writer. */
export type StampedWriter = typeof appendStampedMessageInWorkspace;

/**
 * What the post decided before its write. `stamp.stage` is the destination when the advance was granted,
 * and the stage the thread stands on otherwise. `advance` is present only when an advance was asked.
 */
export type WriteSituation = {
  stamp: MessageStamp;
  advance?: { decision: string };
};

const NEXT_STEP = "post_without_advance_to";
const NOT_WRITTEN_GRANTED =
  "The message was not written. The stage advance was granted; post again without advanceTo.";
const NOT_WRITTEN_UNKNOWN =
  "The message was not written, and the stage is unknown. Read the thread to check its stage, then post again without advanceTo.";
const UNCERTAIN_PLAIN =
  "The message write is uncertain. Read the thread before posting again.";
const UNCERTAIN_GRANTED =
  "The message write is uncertain, and the stage advance was granted. Read the thread before posting again.";
const UNCERTAIN_UNKNOWN =
  "The message write is uncertain, and the stage is unknown. Read the thread to check its stage and messages before posting again.";

/**
 * The write of a planned post. The core marks every failure after its append started as
 * `message_write_uncertain`, so a failure reaching here as anything else happened before the write:
 * under a granted advance or an unknown answer it is `message_not_written`. Any other failure keeps its
 * own error.
 */
export async function writeStamped(
  writer: StampedWriter,
  info: WorkspaceInfo,
  threadId: string,
  input: MessageInput,
  situation: WriteSituation
): Promise<ChatMessage> {
  try {
    return await writer(info, threadId, input, situation.stamp);
  } catch (error) {
    throw writeFailureOf(error, situation);
  }
}

function writeFailureOf(error: unknown, situation: WriteSituation): unknown {
  if (isUncertainWrite(error)) return uncertainOf(situation);
  if (!isGrantedOrUnknown(situation)) return error;
  return notWrittenOf(situation, causeOf(error));
}

/**
 * A failure after the append started. The stage is given only when it is known: the destination of a
 * grant, or the stage the thread stands on when the advance was refused or not asked. An unknown answer
 * omits it and says the stage must be checked.
 */
function uncertainOf(situation: WriteSituation): OperationError {
  const decision = situation.advance?.decision;
  if (decision === undefined) {
    return new OperationError("message_write_uncertain", UNCERTAIN_PLAIN);
  }
  if (decision === "unknown") {
    return new OperationError("message_write_uncertain", UNCERTAIN_UNKNOWN, {
      advance: decision
    });
  }
  const message = decision === "advanced" ? UNCERTAIN_GRANTED : UNCERTAIN_PLAIN;
  return new OperationError("message_write_uncertain", message, {
    advance: decision,
    stage: situation.stamp.stage
  });
}

/** A failure before the append started, under a granted advance or an unknown answer. */
function notWrittenOf(
  situation: WriteSituation,
  cause: string
): OperationError {
  if (situation.advance?.decision === "unknown") {
    return new OperationError("message_not_written", NOT_WRITTEN_UNKNOWN, {
      advance: "unknown",
      cause,
      nextStep: NEXT_STEP
    });
  }
  return new OperationError("message_not_written", NOT_WRITTEN_GRANTED, {
    stage: situation.stamp.stage,
    advance: "advanced",
    cause,
    nextStep: NEXT_STEP
  });
}

function isUncertainWrite(error: unknown): boolean {
  return (
    error instanceof OperationError && error.code === "message_write_uncertain"
  );
}

function isGrantedOrUnknown(situation: WriteSituation): boolean {
  const decision = situation.advance?.decision;
  return decision === "advanced" || decision === "unknown";
}

function causeOf(error: unknown): string {
  if (error instanceof WriteLockTimeoutError) return "lock_timeout";
  if (error instanceof OperationError && error.code === "thread_not_found") {
    return "thread_missing";
  }
  return "internal";
}
