/**
 * The approvals of one Codex turn, answered from the panel. Each request the gate asks is opened in the
 * permission store of its run, beside the Claude requests. The gate aborts the signal whenever it closes a
 * request, and the request closes in that same step, so a decision that comes later finds it closed.
 */

import {
  DENY,
  PERMISSION_SUMMARY_CHARS,
  boundedTextOf
} from "../core/supervision-permissions.js";
import type {
  ApprovalDecision,
  ApprovalKind,
  ApprovalSummary
} from "./codex-app-server-types.js";
import { keyOf } from "./codex-app-server-approvals.js";
import type { HostUseLedger } from "./codex-host-usage.js";
import type {
  PermissionStatus,
  PermissionStore,
  QueryReply
} from "./supervision-permission-store.js";

export type ApprovalBridgeOptions = {
  permissions: PermissionStore;
  runId: string;
  workspaceId: string;
  /** The mARC thread of the turn. */
  threadId: string;
  /** How long the human has to answer. The gate uses the same window, so both close at one instant. */
  windowMs: number;
  /** The instant the run's time limit ends, in epoch milliseconds. No request outlives it. */
  deadline: number;
  /** The clock, in epoch milliseconds. */
  now: () => number;
};

/** The answer the gate waits for: the human's decision, or the decline that closes the request. */
export type ApprovalAnswer = (
  summary: ApprovalSummary,
  closing: AbortSignal
) => Promise<ApprovalDecision>;

type Detail = Readonly<Record<string, unknown>>;

/** The title word the panel shows for each kind of approval. The MCP title is the tool's name. */
const TOOL_NAME_BY_KIND: Readonly<
  Record<ApprovalKind, (detail: Detail) => string>
> = {
  command: () => "command",
  file_change: () => "file change",
  mcp_elicitation: (detail) => textOf(detail.toolName) ?? "MCP tool"
};

/** The bounded text the panel shows for each kind of approval. */
const SUMMARY_BY_KIND: Readonly<
  Record<ApprovalKind, (detail: Detail) => string>
> = {
  command: commandSummary,
  file_change: fileChangeSummary,
  mcp_elicitation: mcpSummary
};

/** The deny message kept for a request, per reason the gate closed it. Any other reason is a notSupervised deny. */
const DENY_BY_REASON: Readonly<Partial<Record<string, string>>> = {
  deadline: DENY.timeout
};

/** The decision the gate receives, per status the store settles. An unknown request is declined. */
const DECISION_BY_STATUS: Readonly<Record<PermissionStatus, ApprovalDecision>> =
  {
    open: "decline",
    allow: "accept",
    deny: "decline"
  };

/** Opens one request per approval, and answers the gate with the panel's decision. */
export function createCodexApprovalBridge(
  options: ApprovalBridgeOptions
): ApprovalAnswer {
  return async (summary, closing) => {
    if (closing.aborted) return "decline";
    const { permissions, runId } = options;
    const record = permissions.open({
      runId,
      workspaceId: options.workspaceId,
      threadId: options.threadId,
      toolName: TOOL_NAME_BY_KIND[summary.kind](summary.detail),
      summary: SUMMARY_BY_KIND[summary.kind](summary.detail),
      expiresAtMs: Math.min(options.now() + options.windowMs, options.deadline)
    });
    closing.addEventListener(
      "abort",
      () => {
        const message = DENY_BY_REASON[String(closing.reason)];
        permissions.denyRequest(
          runId,
          record.requestId,
          message ?? DENY.notSupervised
        );
      },
      { once: true }
    );
    const status = await permissions.wait(runId, record.requestId);
    return DECISION_BY_STATUS[status ?? "deny"];
  };
}

function textOf(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  return value;
}

/** A labelled part of a summary, or nothing when the value is missing. */
function labelled(label: string, value: unknown): string {
  const text = textOf(value);
  if (text === undefined) return "";
  return ` (${label}: ${text})`;
}

/** The command text, with its working directory kept whole. The command gives way when the two do not fit. */
function commandSummary(detail: Detail): string {
  const cwd = labelled("cwd", detail.cwd);
  const room = Math.max(0, PERMISSION_SUMMARY_CHARS - cwd.length);
  const command = textOf(detail.commandPreview) ?? "command";
  return boundedTextOf(command.slice(0, room) + cwd);
}

function fileChangeSummary(detail: Detail): string {
  const reason = textOf(detail.reason) ?? "file change";
  return boundedTextOf(reason + labelled("grantRoot", detail.grantRoot));
}

/** The server, the tool, and the parameters the panel may show, or the prompt when there are no parameters. */
function mcpSummary(detail: Detail): string {
  const server = textOf(detail.serverName) ?? "MCP server";
  const tool = textOf(detail.toolName) ?? "tool";
  const body = textOf(detail.paramsPreview) ?? textOf(detail.messagePreview);
  return boundedTextOf(`${server} · ${tool}${bodyTail(body)}`);
}

function bodyTail(body: string | undefined): string {
  if (body === undefined) return "";
  return `: ${body}`;
}

/**
 * What the host gate receives for one host request: the panel's decision, or the reason the request was left to
 * the other clients. Only a panel decision is answered on the host, so every other close sends no reply.
 */
export type HostOutcome = { decision: ApprovalDecision } | { leave: string };

/** Answers one host request for the gate, from the panel, or with the reason it closed. */
export type HostAnswer = (
  nativeSessionId: string,
  summary: ApprovalSummary,
  closing: AbortSignal
) => Promise<HostOutcome>;

export type HostBridgeOptions = {
  permissions: PermissionStore;
  ledger: HostUseLedger;
  workspaceKey: string;
  generation: number;
  workspaceId: string;
  /** The mARC thread of a native session the host keeps. Absent when the session has none. */
  threadOf: (nativeSessionId: string) => string | undefined;
  /** How long the human has to answer. */
  windowMs: number;
  now: () => number;
};

/** The deny message a gate closure gives the request, per reason. Any other reason is a notSupervised deny. */
const HOST_DENY_BY_REASON: Readonly<Partial<Record<string, string>>> = {
  resolved_elsewhere: DENY.resolvedElsewhere
};

/** Opens one host request in the panel, and answers the gate only with what the panel decided. */
export function createCodexHostApprovalBridge(
  options: HostBridgeOptions
): HostAnswer {
  return async (nativeSessionId, summary, closing) => {
    const threadId = options.threadOf(nativeSessionId);
    if (threadId === undefined) return { leave: "unmapped_thread" };
    if (closing.aborted) return { leave: String(closing.reason) };
    const { permissions, ledger, workspaceKey } = options;
    const record = permissions.openHost({
      host: {
        workspaceKey,
        generation: options.generation,
        nativeSessionId,
        nativeRequestKey: keyOf(summary.nativeId)
      },
      workspaceId: options.workspaceId,
      threadId,
      toolName: TOOL_NAME_BY_KIND[summary.kind](summary.detail),
      summary: SUMMARY_BY_KIND[summary.kind](summary.detail),
      expiresAtMs: options.now() + options.windowMs
    });
    ledger.adjust(workspaceKey, "pendingApprovals", 1);
    closing.addEventListener(
      "abort",
      () => {
        const message = HOST_DENY_BY_REASON[String(closing.reason)];
        permissions.denyRequest(
          record.runId,
          record.requestId,
          message ?? DENY.notSupervised
        );
      },
      { once: true }
    );
    await permissions.wait(record.runId, record.requestId);
    ledger.adjust(workspaceKey, "pendingApprovals", -1);
    return outcomeOf(
      permissions.query(record.runId, record.requestId),
      closing
    );
  };
}

/**
 * The deny messages that answer the host with a decline: the user's deny, and the deadline. A request the other
 * clients closed, or the gate closed, is a reason that sends nothing.
 */
const HOST_DECLINE_MESSAGES: ReadonlySet<string | undefined> = new Set([
  DENY.userDenied,
  DENY.timeout
]);

/** A panel allow, or a deny the user chose or the deadline closed, answers the host. Any other close sends nothing. */
function outcomeOf(
  view: QueryReply | undefined,
  closing: AbortSignal
): HostOutcome {
  if (closing.aborted) return { leave: String(closing.reason) };
  if (view?.status === "allow") return { decision: "accept" };
  if (view?.status === "deny" && HOST_DECLINE_MESSAGES.has(view.message)) {
    return { decision: "decline" };
  }
  return { leave: "unanswered" };
}
