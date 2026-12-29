import { OperationError } from "../src/core/operation-error.js";
import { appendStampedMessageInWorkspace } from "../src/core/threads.js";
import { WriteLockTimeoutError } from "../src/core/write-coordination.js";
import { BODY, STAMP, fakeDaemon } from "./mcp-message-advance-fixtures.js";

export type Failure = {
  code?: string;
  details?: unknown;
  message?: string;
};

/** The rejection of a promise, or undefined when it resolves. */
export function failureOf(
  promise: Promise<unknown>
): Promise<Failure | undefined> {
  return promise.then(
    () => undefined,
    (error: Failure) => error
  );
}

/** A lock whose writer runs to completion and whose release then fails, as a Windows handle can. */
export async function runThenFailRelease<T>(
  _marcPath: string,
  _resource: string,
  writer: () => Promise<T>
): Promise<T> {
  await writer();
  throw Object.assign(new Error("EPERM: release refused"), { code: "EPERM" });
}

/** The core writer with only its lock release failing: the append itself is real. */
export const releaseFails = (
  info: Parameters<typeof appendStampedMessageInWorkspace>[0],
  threadId: string,
  input: Parameters<typeof appendStampedMessageInWorkspace>[2],
  stamp: Parameters<typeof appendStampedMessageInWorkspace>[3]
) =>
  appendStampedMessageInWorkspace(info, threadId, input, stamp, {
    withLock: runThenFailRelease
  });

export const GRANTED = {
  status: 200,
  body: {
    decision: "done",
    stage: "review",
    operationId: "op-1",
    droppedHolds: 0
  }
};

/** The stamp and the granted advance answer; nothing else is needed before the write. */
export function grantingDaemon() {
  return fakeDaemon({ stamp: STAMP, "agent-advance": GRANTED });
}

export function timeoutWriter() {
  return async () => {
    throw new WriteLockTimeoutError("thread:cafe1234abcd5678");
  };
}

export function uncertainWriter() {
  return async () => {
    throw new OperationError(
      "message_write_uncertain",
      "The message write is uncertain. Read the thread before posting again."
    );
  };
}

/** How many times the body appears in CHAT.md. */
export function postedCount(markdown: string): number {
  return markdown.split(BODY.body).length - 1;
}
