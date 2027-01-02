import type { WorkspaceInfo } from "../../types.js";
import { sectionChunks } from "./chunks.js";
import {
  MEMORY_SOURCE_AUTHORITIES,
  type MemoryChunk,
  type MemorySource
} from "./contract.js";
import { FileSession, type MemoryFilePort } from "./file-session.js";
import { rootRelativePath } from "./files.js";
import { markdownToIndexText } from "./markdown-text.js";
import { memorySourcesOf, type SourceIdentity } from "./identity.js";
import {
  parseMarkdownSections,
  sectionsOrOverview,
  sourceLines
} from "./sections.js";
import { resolveClosedThreads, type ClosedThread } from "./threads.js";

const SUMMARY_LEVELS = [2];

export function summaryIdentities(
  info: WorkspaceInfo,
  threads: readonly ClosedThread[]
): SourceIdentity[] {
  return threads.map(
    (thread): SourceIdentity => ({
      sourceType: "summary",
      threadId: thread.threadId,
      title: thread.title,
      closedAt: thread.closedAt,
      summaryPath: thread.summaryPath,
      relativeSummaryPath: thread.relativeSummaryPath,
      reference: thread.reference,
      sourcePath: rootRelativePath(info, thread.summaryPath),
      authority: MEMORY_SOURCE_AUTHORITIES.summary,
      hashTitle: thread.title,
      file: thread.summary,
      chunks: (markdown) =>
        summaryChunks(thread.threadId, thread.title, markdown)
    })
  );
}

export async function readSummarySources(
  info: WorkspaceInfo,
  port?: MemoryFilePort
): Promise<MemorySource[]> {
  const session = new FileSession(info.rootPath, port);
  const threads = await resolveClosedThreads(info, session);
  return memorySourcesOf(summaryIdentities(info, threads));
}

function summaryChunks(
  threadId: string,
  title: string,
  markdown: string
): MemoryChunk[] {
  return [
    identityChunk(threadId, title, markdown),
    ...sectionChunks(
      `${threadId}:source`,
      sectionsOrOverview(markdown, SUMMARY_LEVELS)
    )
  ];
}

function identityChunk(
  threadId: string,
  title: string,
  markdown: string
): MemoryChunk {
  const synthesis = executiveSynthesis(markdown);
  return {
    recordId: `${threadId}:identity`,
    kind: "identity",
    text: synthesis.text,
    embeddingText: `Thread: ${title}. Summary: ${synthesis.text}`,
    lineStart: synthesis.lineStart,
    lineEnd: synthesis.lineEnd,
    passageOrdinal: 0
  };
}

// The first section with text; otherwise the whole file.
function executiveSynthesis(markdown: string): {
  text: string;
  lineStart: number;
  lineEnd: number;
} {
  const first = parseMarkdownSections(markdown, SUMMARY_LEVELS).find(
    (section) => section.text
  );
  if (first)
    return {
      text: `${first.title}. ${first.text}`,
      lineStart: first.lineStart,
      lineEnd: first.lineEnd
    };
  return {
    text: markdownToIndexText(markdown),
    lineStart: 1,
    lineEnd: sourceLines(markdown).length
  };
}
