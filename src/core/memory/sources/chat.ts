import { parseMessages } from "../../markdown.js";
import type { ChatMessage, WorkspaceInfo } from "../../types.js";
import { passageEmbeddingContext } from "./chunks.js";
import {
  MEMORY_SOURCE_AUTHORITIES,
  type MemoryChunk,
  type MemorySource
} from "./contract.js";
import { FileSession, type MemoryFilePort } from "./file-session.js";
import { rootRelativePath } from "./files.js";
import { markdownToIndexText } from "./markdown-text.js";
import { memorySourcesOf, type SourceIdentity } from "./identity.js";
import { resolveClosedThreads, type ClosedThread } from "./threads.js";

const MESSAGE_PATTERN =
  /<!-- marc-message([\s\S]*?)-->\s*([\s\S]*?)\s*<!-- \/marc-message -->/g;
const MESSAGE_END = "<!-- /marc-message -->";

export type MessageLineRange = {
  messageId: string;
  lineStart: number;
  lineEnd: number;
};

// Pure: 1-based lines of each message's opening and closing markers.
export function messageLineRanges(markdown: string): MessageLineRange[] {
  return [...markdown.matchAll(MESSAGE_PATTERN)].flatMap((match) =>
    lineRangeOf(markdown, match)
  );
}

// Pure: the range for one message id, or undefined when the id is absent.
export function findMessageLines(
  ranges: readonly MessageLineRange[],
  messageId: string
): MessageLineRange | undefined {
  return ranges.find((range) => range.messageId === messageId);
}

// Closed threads only; each CHAT.md becomes one source with one section per
// message.
export function chatIdentities(
  info: WorkspaceInfo,
  threads: readonly ClosedThread[]
): SourceIdentity[] {
  return threads.flatMap((thread) => chatIdentity(info, thread));
}

export async function readChatSources(
  info: WorkspaceInfo,
  port?: MemoryFilePort
): Promise<MemorySource[]> {
  const session = new FileSession(info.rootPath, port);
  const threads = await resolveClosedThreads(info, session);
  return memorySourcesOf(chatIdentities(info, threads));
}

function chatIdentity(
  info: WorkspaceInfo,
  thread: ClosedThread
): SourceIdentity[] {
  const chat = thread.chat;
  if (!chat) return [];
  return [
    {
      sourceType: "chat",
      threadId: thread.threadId,
      title: thread.title,
      closedAt: thread.closedAt,
      summaryPath: thread.summaryPath,
      relativeSummaryPath: thread.relativeSummaryPath,
      reference: thread.reference,
      sourcePath: rootRelativePath(info, chat.path),
      authority: MEMORY_SOURCE_AUTHORITIES.chat,
      hashTitle: thread.title,
      file: chat,
      chunks: (markdown) => messageChunks(thread.threadId, markdown)
    }
  ];
}

function messageChunks(threadId: string, markdown: string): MemoryChunk[] {
  const ranges = messageLineRanges(markdown);
  return parseMessages(markdown).flatMap((message) =>
    messageChunk(threadId, message, findMessageLines(ranges, message.id))
  );
}

function messageChunk(
  threadId: string,
  message: ChatMessage,
  lines: MessageLineRange | undefined
): MemoryChunk[] {
  if (!lines) return [];
  const sectionTitle = `${message.agentId} ${message.timestamp}`;
  const text = markdownToIndexText(message.body);
  return [
    {
      recordId: `${threadId}:chat:${message.id}`,
      kind: "section",
      sectionTitle,
      text,
      embeddingText: passageEmbeddingContext(sectionTitle, text),
      lineStart: lines.lineStart,
      lineEnd: lines.lineEnd,
      passageOrdinal: 0,
      messageId: message.id,
      agentId: message.agentId
    }
  ];
}

function lineRangeOf(
  markdown: string,
  match: RegExpMatchArray
): MessageLineRange[] {
  const messageId = messageIdOf(match[1] ?? "");
  if (!messageId) return [];
  const start = match.index ?? 0;
  const end = start + match[0].lastIndexOf(MESSAGE_END);
  return [
    {
      messageId,
      lineStart: lineOf(markdown, start),
      lineEnd: lineOf(markdown, end)
    }
  ];
}

function messageIdOf(meta: string): string | undefined {
  return /^\s*id:\s*(.*?)\s*$/m.exec(meta)?.[1] || undefined;
}

function lineOf(markdown: string, offset: number): number {
  return markdown.slice(0, offset).split("\n").length;
}
