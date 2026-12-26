// The shared approval mode of the fake Codex host. One human approval goes to every client, the first answer settles it,
// and every answer is logged with the name its client gave. The host hands in its own send and fan-out, so this module
// never touches a socket by itself. Test-only.
import fs from "node:fs";
import os from "node:os";

/** The approval ids the shared mode hands out, the thread each one belongs to, and the name each client gave. */
const approvals = { nextId: 100, pending: new Map(), names: new WeakMap() };

/** Test-only handlers of the shared mode. The default host has none of them, so it answers them as unknown. */
export function sharedHandlersOf({ sendToAll }) {
  return {
    "fixture/hello": (message, ctx) => {
      approvals.names.set(ctx.socket, message.params.name);
      return { result: {} };
    },
    "fixture/requestApproval": (message, ctx) => {
      const id = approvals.nextId;
      approvals.nextId += 1;
      approvals.pending.set(id, message.params.threadId);
      sendToAll(ctx, {
        id,
        method: "item/commandExecution/requestApproval",
        params: {
          threadId: message.params.threadId,
          turnId: `fake-turn-approval-${id}`,
          command: "ls",
          cwd: "/x",
          availableDecisions: ["accept", "decline"]
        }
      });
      return { result: { requestId: id } };
    },
    "fixture/autoReviewDenied": (message, ctx) => {
      sendToAll(ctx, {
        method: "item/autoApprovalReview/completed",
        params: {
          threadId: message.params.threadId,
          reviewId: "fake-review",
          review: { status: "denied" }
        }
      });
      return { result: {} };
    }
  };
}

/** The first answer to an approval settles it: the other clients get serverRequest/resolved. */
function settleApproval(ctx, message, threadId, send) {
  approvals.pending.delete(message.id);
  const others = [...ctx.sockets].filter((socket) => socket !== ctx.socket);
  for (const socket of others) {
    send(socket, {
      method: "serverRequest/resolved",
      params: { threadId, requestId: message.id }
    });
  }
}

/**
 * A client's answer to a server request. The first answer counts, and the other clients get serverRequest/resolved.
 * Every answer is logged with the name its client gave, so a test sees who answered first and what was sent.
 */
export function answerApproval(message, ctx, { send }) {
  const threadId = approvals.pending.get(message.id);
  const first = threadId !== undefined;
  if (first) settleApproval(ctx, message, threadId, send);
  const entry = {
    requestId: message.id,
    from: approvals.names.get(ctx.socket) ?? "unnamed",
    first,
    result: message.result ?? message.error ?? null
  };
  fs.appendFileSync(
    process.env.FAKE_APPROVAL_LOG ?? os.devnull,
    `${JSON.stringify(entry)}\n`
  );
}
