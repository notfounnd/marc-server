import {
  attachArtifact,
  createThread,
  listThreads,
  readThread,
  readThreadInfo,
  readThreadSince,
  readThreadTail,
  writeThreadSummary
} from "../core/workspace.js";
import { ThreadSummaryError } from "../core/thread-summary.js";
import {
  LONG_LINE_CHARS,
  MAX_LONG_LINES,
  MAX_MESSAGE_CHARS,
  MAX_MESSAGE_LINES
} from "../core/guards.js";
import type { ChatMessage } from "../core/types.js";
import { fetchThreadActivity, observeSessionActivity } from "./daemon.js";
import { gatedSchema, toolError, withBootstrap } from "./responses.js";
import { postMessageWithActivation } from "./message-post-stamp.js";
import { withResolvedThread } from "./resolved-thread.js";
import {
  fieldsOf,
  originOfUse,
  type CallIdentity,
  type IdentityFields
} from "./call-identity.js";
import { McpToolCoordinator, registerMcpTool } from "./tool-registration.js";
import type { McpOptions } from "./types.js";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerThreadTools(
  server: McpServer,
  coordinator: McpToolCoordinator,
  workspaceRoot: string,
  options: McpOptions
): void {
  registerMcpTool(
    server,
    coordinator,
    "thread_create",
    "Create a new mARC thread in this workspace.",
    gatedSchema({ title: z.string().min(1) }),
    async (input) =>
      withBootstrap(input, async () => createThread(workspaceRoot, input.title))
  );
  registerMcpTool(
    server,
    coordinator,
    "thread_write_summary",
    "Create or update a thread summary. Creation closes the thread by writing SUMMARY.md; updates require the current summary revision. The caller supplies free-form Markdown. See docs/agent-workflows.md#closing-threads for composition guidance.",
    gatedSchema({
      threadId: z.string().min(1),
      body: z.string(),
      mode: z.enum(["create", "update"]).optional(),
      expectedSummaryRevision: z
        .string()
        .optional()
        .describe(
          "Required for update; the lowercase SHA-256 revision from thread_read or thread_info."
        )
    }),
    async (input) => {
      try {
        return await withBootstrap(input, async () =>
          writeThreadSummary(workspaceRoot, {
            threadId: input.threadId,
            body: input.body,
            mode: input.mode,
            expectedSummaryRevision: input.expectedSummaryRevision,
            activity:
              input.mode === "update"
                ? undefined
                : await fetchThreadActivity(
                    options,
                    workspaceRoot,
                    input.threadId
                  )
          })
        );
      } catch (error) {
        if (error instanceof ThreadSummaryError) {
          return toolError(error.code, error.message, error.details);
        }
        return toolError("internal_error", "Tool execution failed.");
      }
    }
  );
  registerMcpTool(
    server,
    coordinator,
    "message_post",
    `Append a structured Markdown message to a thread. Keep a message at most ${MAX_MESSAGE_CHARS} characters, at most ${MAX_MESSAGE_LINES} lines, and at most ${MAX_LONG_LINES} lines longer than ${LONG_LINE_CHARS} characters; attach long detail as artifacts. Pass the full thread ID: a suffix is refused for writes. In a governed thread, the lead can pass advanceTo, a later stage, to advance the stage with this message; a refused advance still posts the message and reports why in the result.`,
    gatedSchema({
      threadId: z.string().min(1),
      agentId: z.string().min(1),
      body: z.string().min(1),
      role: z.string().optional(),
      artifacts: z.array(z.string()).optional(),
      advanceTo: z
        .string()
        .optional()
        .describe(
          "Optional. A fixed stage strictly ahead of the current one: planning, execution or review. Only the lead's post advances. Free text is accepted here and refused by the daemon, so the message is never blocked."
        )
    }),
    async (input, call) => {
      const posted: { message?: ChatMessage } = {};
      const result = await withBootstrap(input, async () => {
        posted.message = await postMessageWithActivation(
          options,
          workspaceRoot,
          input.threadId,
          {
            agentId: input.agentId,
            body: input.body,
            role: input.role,
            artifacts: input.artifacts
          },
          input.advanceTo === undefined
            ? undefined
            : { to: input.advanceTo, identity: await advanceIdentityOf(call) }
        );
        return posted.message;
      });
      reportPostedActivity(result, {
        workspaceRoot,
        message: posted.message,
        agentId: input.agentId,
        options,
        call
      });
      return result;
    }
  );
  registerMcpTool(
    server,
    coordinator,
    "message_attach_artifact",
    "Write an artifact under a thread artifacts folder and return its relative link. Pass the full thread ID and a plain file name: no folder, parent reference, drive, or colon.",
    gatedSchema({
      threadId: z.string().min(1),
      fileName: z.string().min(1),
      content: z.string()
    }),
    async (input) =>
      withBootstrap(input, async () => ({
        path: await attachArtifact(
          workspaceRoot,
          input.threadId,
          input.fileName,
          input.content
        )
      }))
  );
  registerMcpTool(
    server,
    coordinator,
    "thread_list",
    "List threads in this workspace. Defaults to open threads; pass status 'closed' or 'all' when needed.",
    gatedSchema({ status: z.enum(["open", "closed", "all"]).optional() }),
    async (input) =>
      withBootstrap(input, async () =>
        listThreads(workspaceRoot, { status: input.status })
      )
  );
  registerMcpTool(
    server,
    coordinator,
    "thread_read",
    "Read a thread transcript by full ID or unique 8-character hexadecimal suffix. Returns the canonical threadId and lastMessageId; agents should store the cursor and prefer thread_read_since on later reads. Markdown is omitted by default to avoid duplicating messages.",
    gatedSchema({
      threadId: z
        .string()
        .min(1)
        .describe("Full thread ID or an 8-character hexadecimal suffix."),
      includeMarkdown: z.boolean().optional(),
      includeMessages: z.boolean().optional(),
      includeSummary: z.boolean().optional()
    }),
    async (input) =>
      withResolvedThread(input, workspaceRoot, async (threadId) => ({
        ...(await readThread(workspaceRoot, threadId, {
          includeMarkdown: input.includeMarkdown,
          includeMessages: input.includeMessages,
          includeSummary: input.includeSummary
        })),
        threadId
      }))
  );
  registerMcpTool(
    server,
    coordinator,
    "thread_read_since",
    "Read only messages added after afterMessageId by full thread ID or unique 8-character hexadecimal suffix. Returns the canonical threadId. If the cursor is missing, returns cursor_not_found and shouldReadFullThread=true so the agent can announce fallback and call thread_read explicitly.",
    gatedSchema({
      threadId: z
        .string()
        .min(1)
        .describe("Full thread ID or an 8-character hexadecimal suffix."),
      afterMessageId: z.string().min(1)
    }),
    async (input) =>
      withResolvedThread(input, workspaceRoot, async (threadId) => ({
        ...(await readThreadSince(
          workspaceRoot,
          threadId,
          input.afterMessageId
        )),
        threadId
      }))
  );
  registerMcpTool(
    server,
    coordinator,
    "thread_info",
    "Read cheap thread metadata by full ID or unique 8-character hexadecimal suffix. Returns the canonical threadId and the existing id field.",
    gatedSchema({
      threadId: z
        .string()
        .min(1)
        .describe("Full thread ID or an 8-character hexadecimal suffix.")
    }),
    async (input) =>
      withResolvedThread(input, workspaceRoot, async (threadId) => {
        const info = await readThreadInfo(workspaceRoot, threadId);
        return { ...info, threadId: info.id };
      })
  );
  registerMcpTool(
    server,
    coordinator,
    "thread_tail",
    "Read the last N messages by full thread ID or unique 8-character hexadecimal suffix. Returns the canonical threadId. Use this for quick context when unnecessary full transcript output would waste tokens.",
    gatedSchema({
      threadId: z
        .string()
        .min(1)
        .describe("Full thread ID or an 8-character hexadecimal suffix."),
      limit: z.number().int().min(1).max(50).optional()
    }),
    async (input) =>
      withResolvedThread(input, workspaceRoot, async (threadId) => ({
        ...(await readThreadTail(workspaceRoot, threadId, {
          limit: input.limit
        })),
        threadId
      }))
  );
}

/**
 * The identity an advance carries: the call's fields, with the origin read for this advance. The read happens here, on
 * the advance only, so a plain post never waits for it.
 */
async function advanceIdentityOf(
  call: CallIdentity | undefined
): Promise<IdentityFields | undefined> {
  if (call === undefined) return undefined;
  return fieldsOf(call, await originOfUse(call));
}

/**
 * Fire and forget: a failed or slow observation never changes the tool result.
 * The thread ID is the canonical one from the stored message, not the input.
 */
function reportPostedActivity(
  result: CallToolResult,
  activity: {
    workspaceRoot: string;
    message: ChatMessage | undefined;
    agentId: string;
    options: McpOptions;
    call: CallIdentity | undefined;
  }
): void {
  if (result.isError === true || activity.message === undefined) return;
  void observeSessionActivity(activity.options, activity.call, {
    workspaceRoot: activity.workspaceRoot,
    threadId: activity.message.threadId,
    agentId: activity.agentId
  }).catch(() => undefined);
}
