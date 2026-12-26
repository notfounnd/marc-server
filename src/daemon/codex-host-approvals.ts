/**
 * The approvals a host link answers. A request reaches every client of the host, and the first answer counts, so the
 * gate replies only with a decision the panel took. Every other close leaves the request to the other clients.
 */
import type {
  ServerRequest,
  ServerRequestReply
} from "./codex-app-server-client.js";
import {
  CONTRACTS,
  keyOf,
  type ApprovalContract
} from "./codex-app-server-approvals.js";
import {
  readRecord,
  readString,
  type ApprovalSummary,
  type CodexDriverEvent,
  type RpcId
} from "./codex-app-server-types.js";
import {
  createCodexHostApprovalBridge,
  type HostAnswer,
  type HostOutcome
} from "./codex-approval-bridge.js";
import type { HostUseLedger } from "./codex-host-usage.js";
import { openLink, type HostLink } from "./codex-host-link.js";
import type {
  CodexHostLaunch,
  HostProcessPorts
} from "./codex-host-process.js";
import type { PermissionStore } from "./supervision-permission-store.js";

export type HostApprovalGate = {
  /** Answers one server request, or resolves undefined when no reply is due. */
  handle: (request: ServerRequest) => Promise<ServerRequestReply | undefined>;
  /** Takes a notification of the link. Only the notifications the gate reads are acted on. */
  notify: (method: string, params: unknown) => void;
  /** Closes every request still open, with no reply. */
  close: () => void;
};

export type HostApprovalGateOptions = {
  answer: HostAnswer;
  /** The diagnostic events of the gate. Absent drops them. */
  emit?: (event: CodexDriverEvent) => void;
};

export type HostApprovals = {
  permissions: PermissionStore;
  ledger: HostUseLedger;
  /** The mARC workspace id of a host. Absent when it is unknown, and then the host gate answers nothing. */
  workspaceIdOf: (workspaceKey: string) => string | undefined;
  /** How long the human has to answer one request. */
  windowMs: number;
  now: () => number;
};

/** A key for one host request: its native session, and its request id with the id's type kept apart. */
function pendingKeyOf(threadId: string, nativeId: RpcId): string {
  return JSON.stringify([threadId, keyOf(nativeId)]);
}

function idOf(value: unknown): RpcId | undefined {
  if (typeof value === "number" || typeof value === "string") return value;
  return undefined;
}

export function createHostApprovalGate(
  options: HostApprovalGateOptions
): HostApprovalGate {
  /** The requests put to the panel and not closed yet, by key. Each entry aborts the request it holds. */
  const pending = new Map<string, AbortController>();
  const emit = options.emit ?? (() => undefined);

  function left(
    method: string,
    nativeId: RpcId,
    reason: string
  ): Promise<undefined> {
    emit({ kind: "approval_left_to_client", method, nativeId, reason });
    return Promise.resolve(undefined);
  }

  function unhandled(request: ServerRequest): Promise<undefined> {
    emit({
      kind: "unhandled_server_request",
      method: request.method,
      nativeId: request.id
    });
    return Promise.resolve(undefined);
  }

  function settle(
    key: string,
    method: string,
    nativeId: RpcId,
    contract: ApprovalContract,
    outcome: HostOutcome
  ): ServerRequestReply | undefined {
    pending.delete(key);
    if (!("decision" in outcome)) {
      emit({
        kind: "approval_left_to_client",
        method,
        nativeId,
        reason: outcome.leave
      });
      return undefined;
    }
    emit({
      kind: "approval",
      method,
      nativeId,
      decision: outcome.decision,
      reason: "answered"
    });
    return { result: contract.reply(outcome.decision) };
  }

  function askPanel(
    request: ServerRequest,
    contract: ApprovalContract,
    params: Record<string, unknown>,
    threadId: string
  ): Promise<ServerRequestReply | undefined> {
    const key = pendingKeyOf(threadId, request.id);
    const closing = new AbortController();
    const summary: ApprovalSummary = {
      kind: contract.kind,
      method: request.method,
      nativeId: request.id,
      threadId,
      turnId: readString(params.turnId),
      detail: contract.summarize(params)
    };
    pending.set(key, closing);
    return options.answer(threadId, summary, closing.signal).then(
      (outcome) => settle(key, request.method, request.id, contract, outcome),
      () =>
        settle(key, request.method, request.id, contract, {
          leave: "callback_failed"
        })
    );
  }

  function handle(
    request: ServerRequest
  ): Promise<ServerRequestReply | undefined> {
    const contract = CONTRACTS.get(request.method);
    if (contract === undefined) return unhandled(request);
    const params = readRecord(request.params);
    const threadId = readString(params?.threadId);
    if (params === undefined || threadId === undefined) {
      return left(request.method, request.id, "malformed_request");
    }
    const verdict = contract.gate(params);
    if (!verdict.ask) return left(request.method, request.id, verdict.reason);
    return askPanel(request, contract, params, threadId);
  }

  /** A server resolved the request, so the other clients need no reply and the panel drops it. */
  function resolvedNotice(params: unknown): void {
    const record = readRecord(params);
    const threadId = readString(record?.threadId);
    const requestId = idOf(record?.requestId);
    if (threadId === undefined || requestId === undefined) return;
    pending.get(pendingKeyOf(threadId, requestId))?.abort("resolved_elsewhere");
  }

  /** An automatic refusal opens no request. Only the denied review is recorded. */
  function autoReviewNotice(params: unknown): void {
    const record = readRecord(params);
    if (readRecord(record?.review)?.status !== "denied") return;
    emit({
      kind: "auto_review_denied",
      reviewId: readString(record?.reviewId)
    });
  }

  const NOTICES: Readonly<Partial<Record<string, (params: unknown) => void>>> =
    {
      "serverRequest/resolved": resolvedNotice,
      "item/autoApprovalReview/completed": autoReviewNotice
    };

  function notify(method: string, params: unknown): void {
    NOTICES[method]?.(params);
  }

  function close(): void {
    for (const closing of [...pending.values()]) closing.abort("link_closed");
  }

  return { handle, notify, close };
}

/** What a host link needs to know about its host. The controller's start info has all of it. */
export type HostLinkInfo = {
  launch: CodexHostLaunch;
  endpoint: string;
  workspaceKey: string;
  generation: number;
};

/** The gate of one host, or undefined when the host has no mARC workspace to show its requests in. */
function approvalsOf(
  ports: HostApprovals | undefined,
  host: HostLinkInfo,
  sessions: ReadonlyMap<string, { threadId: string }>
): HostApprovalGate | undefined {
  if (ports === undefined) return undefined;
  const workspaceId = ports.workspaceIdOf(host.workspaceKey);
  if (workspaceId === undefined) return undefined;
  return createHostApprovalGate({
    answer: createCodexHostApprovalBridge({
      permissions: ports.permissions,
      ledger: ports.ledger,
      workspaceKey: host.workspaceKey,
      generation: host.generation,
      workspaceId,
      threadOf: (nativeSessionId) => sessions.get(nativeSessionId)?.threadId,
      windowMs: ports.windowMs,
      now: ports.now
    })
  });
}

/**
 * Opens the link of one host with its approval answers. Without approval ports the link never answers a server
 * request, so every request stays with the other clients.
 */
export async function openHostLink(
  ports: HostProcessPorts,
  approvals: HostApprovals | undefined,
  host: HostLinkInfo,
  sessions: ReadonlyMap<string, { threadId: string }>,
  notified: (method: string, params: unknown) => void
): Promise<HostLink | undefined> {
  const gate = approvalsOf(approvals, host, sessions);
  const link = await openLink(ports, host.launch, host.endpoint, {
    onNotification: (method, params) => {
      notified(method, params);
      gate?.notify(method, params);
    },
    answer: gate?.handle
  });
  if (link === undefined) return undefined;
  void link.closed.then(() => gate?.close());
  return link;
}
