import fs from "node:fs/promises";
import path from "node:path";
import { parseMessages } from "../../markdown.js";
import { safeJoin } from "../../paths.js";
import type { WorkspaceInfo } from "../../types.js";
import type { FileSession, SourceFile } from "./file-session.js";
import { marcRelativePath } from "./files.js";

const SUMMARY_FILE = "SUMMARY.md";
const CHAT_FILE = "CHAT.md";
export const ARTIFACTS_DIRECTORY = "artifacts";

// A closed thread is a thread directory whose SUMMARY.md has text. Its title and
// artifact links come from CHAT.md, which is read once per thread.
export type ClosedThread = {
  threadId: string;
  title: string;
  closedAt?: string;
  reference: string;
  threadPath: string;
  summaryPath: string;
  relativeSummaryPath: string;
  summary: SourceFile;
  chat?: SourceFile;
  /** Artifact target (artifacts/<file>) to the first CHAT.md message that lists it. */
  artifactMessageIds: ReadonlyMap<string, string>;
};

type SummaryFacts = {
  declaredThreadId?: string;
  closedAt?: string;
  fallbackTitle: string;
};

type ChatFacts = {
  title?: string;
  artifactMessageIds: Map<string, string>;
};

export async function resolveClosedThreads(
  info: WorkspaceInfo,
  session: FileSession
): Promise<ClosedThread[]> {
  const threadsRoot = safeJoin(info.marcPath, "threads");
  const entries = await fs
    .readdir(threadsRoot, { withFileTypes: true })
    .catch(() => []);
  const threads = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => resolveClosedThread(info, session, entry.name))
  );
  return threads
    .filter((thread): thread is ClosedThread => thread !== undefined)
    .sort((left, right) => left.threadId.localeCompare(right.threadId));
}

async function resolveClosedThread(
  info: WorkspaceInfo,
  session: FileSession,
  directoryName: string
): Promise<ClosedThread | undefined> {
  const threadPath = safeJoin(info.marcPath, "threads", directoryName);
  const summary = await session.file(path.join(threadPath, SUMMARY_FILE));
  const summaryFacts = await summary?.facts("summary", summaryFactsOf);
  if (!summary || !summaryFacts) return undefined;
  const chat = await session.file(path.join(threadPath, CHAT_FILE));
  const chatFacts = await chat?.facts("chat", chatFactsOf);
  const threadId = summaryFacts.declaredThreadId ?? directoryName;
  return {
    threadId,
    title: chatFacts?.title ?? summaryFacts.fallbackTitle,
    closedAt: summaryFacts.closedAt,
    reference: `marc://$${threadId}`,
    threadPath,
    summaryPath: summary.path,
    relativeSummaryPath: marcRelativePath(info, summary.path),
    summary,
    chat: chatFacts ? chat : undefined,
    artifactMessageIds: chatFacts?.artifactMessageIds ?? new Map()
  };
}

function summaryFactsOf(markdown: string): SummaryFacts | undefined {
  if (markdown.length === 0) return undefined;
  return {
    declaredThreadId: parseThreadId(markdown),
    closedAt: parseClosedAt(markdown),
    fallbackTitle: parseSummaryTitle(markdown)
  };
}

function chatFactsOf(markdown: string): ChatFacts {
  return {
    title: parseChatTitle(markdown),
    artifactMessageIds: artifactMessageIdsOf(markdown)
  };
}

/** The first message that lists each artifact target, in CHAT.md order. */
export function artifactMessageIdsOf(markdown: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const message of parseMessages(markdown)) {
    for (const artifact of message.artifacts) {
      if (!ids.has(artifact)) ids.set(artifact, message.id);
    }
  }
  return ids;
}

function parseChatTitle(markdown: string): string | undefined {
  return /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim() || undefined;
}

function parseThreadId(markdown: string): string | undefined {
  const rawThreadId = /^Thread:\s+`?([^`\n]+)`?$/m.exec(markdown)?.[1]?.trim();
  if (!rawThreadId) return undefined;
  return normalizeThreadId(rawThreadId);
}

function parseClosedAt(markdown: string): string | undefined {
  return /^Closed:\s+`?([^`\n]+)`?$/m.exec(markdown)?.[1]?.trim();
}

function parseSummaryTitle(markdown: string): string {
  const heading = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
  const title = heading
    ?.replace(/^Resumo\s+-\s+/i, "")
    .replace(/^Summary\s+-\s+/i, "")
    .trim();
  return title || "Thread summary";
}

function normalizeThreadId(rawThreadId: string): string {
  const match = /^marc:\/\/\$([^#\s`]+)/.exec(rawThreadId);
  if (!match) return rawThreadId;
  return match[1]!;
}
