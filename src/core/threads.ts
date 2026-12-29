import fs from "node:fs/promises";
import { newId, slugify, threadSlug } from "./ids.js";
import {
  MESSAGE_STYLE_GUIDE,
  validateMessageBody,
  type MessageRefusal
} from "./guards.js";
import {
  OperationError,
  type OperationErrorDetails
} from "./operation-error.js";
import { parseMessages, renderChatHeader, renderMessage } from "./markdown.js";
import type { MessageStamp } from "./activation-reservation-records.js";
import { safeJoin } from "./paths.js";
import { assertFullThreadId } from "./thread-resolution.js";
import { readThreadSummarySnapshotInWorkspace } from "./thread-summary.js";
import {
  threadWriteResource,
  withWorkspaceWriteLock,
  writeFileAtomically
} from "./write-coordination.js";
import {
  JsonThreadIndexStore,
  readChatInFolder,
  readThreadInfoInFolder,
  ThreadIndexReconciler,
  threadIndexPath
} from "./thread-index.js";
import type {
  ChatMessage,
  MessageInput,
  ThreadInfo,
  ThreadInfoResult,
  ThreadListOptions,
  ThreadReadOptions,
  ThreadReadResult,
  ThreadReadSinceResult,
  ThreadTailOptions,
  ThreadTailResult,
  WorkspaceInfo
} from "./types.js";

export async function createThreadInWorkspace(
  info: WorkspaceInfo,
  title: string
): Promise<ThreadInfo> {
  const createdAt = new Date().toISOString();
  const id = `${threadSlug(title)}-${newId("thread").slice(-8)}`;
  const threadPath = safeJoin(info.marcPath, "threads", id);
  await fs.mkdir(safeJoin(threadPath, "artifacts"), { recursive: true });
  await writeFileAtomically(
    safeJoin(threadPath, "CHAT.md"),
    renderChatHeader(title, id, createdAt)
  );

  return { id, title, path: threadPath, createdAt, status: "open" };
}

export function listThreadsInWorkspace(
  info: WorkspaceInfo,
  options: ThreadListOptions = {}
): Promise<ThreadInfo[]> {
  const threadsRoot = safeJoin(info.marcPath, "threads");
  const reconciler = new ThreadIndexReconciler(
    threadsRoot,
    new JsonThreadIndexStore(threadIndexPath(info.marcPath))
  );
  return reconciler.list(options);
}

/**
 * The two effects of a message write, injectable at their boundary: the file append and the lock that
 * brackets it. Production uses `fs.appendFile` and `withWorkspaceWriteLock`; a test replaces one of them.
 */
export type MessageWriteIo = {
  appendFile: (file: string, data: string) => Promise<void>;
  withLock: typeof withWorkspaceWriteLock;
};

/**
 * The input refusals of a post, in the order the post checks them: the body, then the full thread ID.
 * Both run before any stamp, advance or write, so a refused post changes nothing.
 */
export async function assertMessageWritable(
  info: WorkspaceInfo,
  threadId: string,
  body: string
): Promise<void> {
  assertMessageBody(body);
  await assertFullThreadId(info.rootPath, threadId);
}

export function appendMessageInWorkspace(
  info: WorkspaceInfo,
  threadId: string,
  input: MessageInput,
  io: Partial<MessageWriteIo> = {}
): Promise<ChatMessage> {
  return appendWithStamp(info, threadId, input, undefined, io);
}

/**
 * The only writer that copies a stage and a cycle. Its caller is the trusted post path, which
 * gets the stamp from the daemon's prepare step. MessageInput has no stage or cycle field.
 */
export function appendStampedMessageInWorkspace(
  info: WorkspaceInfo,
  threadId: string,
  input: MessageInput,
  stamp: MessageStamp,
  io: Partial<MessageWriteIo> = {}
): Promise<ChatMessage> {
  return appendWithStamp(info, threadId, input, stamp, io);
}

/** A message body refused by its rule, with the rule and the observed value and limit. */
function assertMessageBody(body: string): void {
  const guard = validateMessageBody(body);
  if (guard.ok) return;
  throw new OperationError(
    "message_rejected",
    `${guard.reason} Message style: ${MESSAGE_STYLE_GUIDE.join(" ")}`,
    refusalDetailsOf(guard)
  );
}

function refusalDetailsOf(refusal: MessageRefusal): OperationErrorDetails {
  return {
    rule: refusal.rule,
    ...(refusal.value === undefined ? {} : { value: refusal.value }),
    ...(refusal.limit === undefined ? {} : { limit: refusal.limit }),
    ...(refusal.threshold === undefined ? {} : { threshold: refusal.threshold })
  };
}

/** The messages of a thread, read from CHAT.md. A missing file has no messages. */
export async function messagesOfThreadInWorkspace(
  info: WorkspaceInfo,
  threadId: string
): Promise<ChatMessage[]> {
  const chatPath = safeJoin(info.marcPath, "threads", threadId, "CHAT.md");
  return parseMessages(await readChatOrEmpty(chatPath));
}

async function readChatOrEmpty(chatPath: string): Promise<string> {
  try {
    return await fs.readFile(chatPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

/**
 * Once the append has started, any failure (the append itself or the lock release after it) leaves
 * CHAT.md possibly changed. The caller must read the thread before it posts again, so the error never
 * claims the message was not written.
 */
function uncertainWriteError(): OperationError {
  return new OperationError(
    "message_write_uncertain",
    "The message write is uncertain. Read the thread before posting again."
  );
}

function stampFields(
  stamp: MessageStamp | undefined
): Pick<ChatMessage, "stage" | "cycle"> {
  if (stamp === undefined) return {};
  return {
    stage: stamp.stage,
    ...(stamp.cycle === undefined ? {} : { cycle: stamp.cycle })
  };
}

async function appendWithStamp(
  info: WorkspaceInfo,
  threadId: string,
  input: MessageInput,
  stamp: MessageStamp | undefined,
  io: Partial<MessageWriteIo>
): Promise<ChatMessage> {
  const { appendFile = fs.appendFile, withLock = withWorkspaceWriteLock } = io;
  await assertMessageWritable(info, threadId, input.body);
  // Set just before the append: a failure from that point on is uncertain, one before it is not.
  const progress = { started: false };

  try {
    return await withLock(
      info.marcPath,
      threadWriteResource(threadId),
      async () => {
        const chatPath = safeJoin(
          info.marcPath,
          "threads",
          threadId,
          "CHAT.md"
        );
        if (!(await exists(chatPath))) {
          throw new OperationError(
            "thread_not_found",
            "The thread was not found."
          );
        }

        const message: ChatMessage = {
          id: newId("msg"),
          threadId,
          timestamp: new Date().toISOString(),
          agentId: slugify(input.agentId),
          role: input.role,
          body: input.body,
          artifacts: input.artifacts ?? [],
          ...stampFields(stamp)
        };
        progress.started = true;
        await appendFile(chatPath, renderMessage(message));
        return message;
      }
    );
  } catch (error) {
    throw progress.started ? uncertainWriteError() : error;
  }
}

export async function readThreadInWorkspace(
  info: WorkspaceInfo,
  threadId: string,
  options: ThreadReadOptions = {}
): Promise<ThreadReadResult> {
  const chatPath = safeJoin(info.marcPath, "threads", threadId, "CHAT.md");
  const markdown = await fs.readFile(chatPath, "utf8");
  const messages = parseMessages(markdown);
  const stats = threadMessageStats(messages);
  const includeMessages = options.includeMessages ?? true;
  const includeSummary = options.includeSummary ?? true;
  const summary = includeSummary
    ? await readThreadSummarySnapshotInWorkspace(info, threadId)
    : undefined;

  return {
    ...(options.includeMarkdown ? { markdown } : {}),
    ...(includeMessages ? { messages } : {}),
    ...(summary
      ? { summary: summary.summary, summaryRevision: summary.summaryRevision }
      : {}),
    ...stats
  };
}

export async function readThreadSinceInWorkspace(
  info: WorkspaceInfo,
  threadId: string,
  afterMessageId: string
): Promise<ThreadReadSinceResult> {
  const chatPath = safeJoin(info.marcPath, "threads", threadId, "CHAT.md");
  const markdown = await fs.readFile(chatPath, "utf8");
  const messages = parseMessages(markdown);
  const cursorIndex = messages.findIndex(
    (message) => message.id === afterMessageId
  );
  const stats = threadMessageStats(messages);
  if (cursorIndex === -1) {
    return {
      ok: false,
      error: "cursor_not_found",
      shouldReadFullThread: true,
      afterMessageId,
      messages: [],
      ...stats
    };
  }

  return {
    ok: true,
    afterMessageId,
    messages: messages.slice(cursorIndex + 1),
    ...stats
  };
}

export async function readThreadInfoInWorkspace(
  info: WorkspaceInfo,
  threadId: string
): Promise<ThreadInfoResult> {
  const thread = await readThreadInfoInFolder(info.rootPath, threadId);
  if (!thread) {
    throw new OperationError("thread_not_found", "The thread was not found.");
  }
  const markdown = await readChatInFolder(thread.path);
  const messages = parseMessages(markdown);
  const stats = threadMessageStats(messages);
  const summary = await readThreadSummarySnapshotInWorkspace(info, threadId);

  return {
    ...thread,
    ...stats,
    updatedAt: stats.updatedAt ?? thread.createdAt,
    summaryAvailable: Boolean(summary),
    ...(summary ? { summaryRevision: summary.summaryRevision } : {})
  };
}

export async function readThreadTailInWorkspace(
  info: WorkspaceInfo,
  threadId: string,
  options: ThreadTailOptions = {}
): Promise<ThreadTailResult> {
  const chatPath = safeJoin(info.marcPath, "threads", threadId, "CHAT.md");
  const markdown = await fs.readFile(chatPath, "utf8");
  const messages = parseMessages(markdown);
  const stats = threadMessageStats(messages);
  const limit = normalizeTailLimit(options.limit);

  return {
    messages: messages.slice(-limit),
    ...stats,
    limit
  };
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function threadMessageStats(messages: ChatMessage[]): {
  messageCount: number;
  lastMessageId?: string;
  updatedAt?: string;
} {
  const lastMessage = messages.at(-1);
  return {
    messageCount: messages.length,
    lastMessageId: lastMessage?.id,
    updatedAt: lastMessage?.timestamp
  };
}

function normalizeTailLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return 10;
  return Math.min(50, Math.max(1, Math.floor(limit)));
}
