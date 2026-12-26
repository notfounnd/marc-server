import {
  createAppServerClient,
  type AppServerStreams
} from "./codex-app-server-client.js";
import {
  describeEnd,
  failureOf,
  type Phase
} from "./codex-app-server-failure.js";
import { createApprovalGate } from "./codex-app-server-approvals.js";
import { readWorkspaceConfig, refusalOf } from "./codex-app-server-trust.js";
import { supervisorMarkerConfig } from "./codex-supervisor-marker.js";
import type { ProjectScope } from "../core/codex-trust.js";
import { usageFromNotification } from "./codex-app-server-usage.js";
import {
  awaitMarcReady,
  clockOf,
  createReadinessWatch,
  STARTUP_METHOD
} from "./codex-mcp-readiness.js";
import {
  readRecord,
  readString,
  type ApprovalDecision,
  type ApprovalSummary,
  type CodexDriverEvent,
  type CodexTurnOutcome,
  type CodexTurnResult,
  type CodexUsage
} from "./codex-app-server-types.js";

export type SandboxMode =
  | "read-only"
  | "workspace-write"
  | "danger-full-access";

export interface CodexTurnRequest {
  cwd: string;
  model: string;
  sandbox: SandboxMode;
  /** The scope Codex derives the workspace trust for. Every write-mode open is gated by it, before it is sent. */
  trustScope: ProjectScope;
  reasoningEffort: string;
  prompt: string;
  /** Set: thread/resume this thread. Unset: thread/start a new one. */
  threadId?: string;
  /** How long an approval waits for the human before mARC declines it. Required, with no default. */
  approvalTimeoutMs: number;
  clientVersion: string;
  /** The supervised run. Set: each stdio MCP server of the thread receives its marker. Unset: the thread gets none. */
  runId?: string;
  /** The clock and the deadline of the turn. The mARC server readiness wait never runs past the deadline. */
  readiness?: { deadlineAt: number; now: () => number };
  /** Awaited before turn/start. When it rejects, no turn starts. */
  onThreadId: (threadId: string) => Promise<void>;
  /** Aborted whenever the gate closes the approval, for any reason. The owner closes its own record then. */
  onApproval: (
    summary: ApprovalSummary,
    closing: AbortSignal
  ) => Promise<ApprovalDecision> | ApprovalDecision;
  onEvent?: (event: CodexDriverEvent) => void;
}

export interface CodexTurnHandle {
  /** Resolves with the turn id once turn/start answered, or undefined if the turn ended before that. */
  started: Promise<string | undefined>;
  /** Resolves once. Only turn/completed, or the end of the transport, decides it. */
  result: Promise<CodexTurnResult>;
  /** Sends turn/interrupt for the running turn. Answers not_running when there is none. */
  interrupt: () => Promise<"sent" | "not_running">;
}

interface DriverState {
  threadId: string | undefined;
  turnId: string | undefined;
  usage: CodexUsage | undefined;
  /** The running total seen after the thread was opened and before turn/start. Undefined when none came. */
  startUsage: CodexUsage | undefined;
  events: CodexDriverEvent[];
}

export interface OpenRequest {
  method: "thread/start" | "thread/resume";
  params: Record<string, unknown>;
}

/**
 * The policy and the reviewer are fixed, whatever the user's Codex configuration says. The automatic
 * reviewer decides first. The human answers only the requests that the App Server still sends for one.
 */
export const APPROVAL_POLICY = "on-request";
export const APPROVALS_REVIEWER = "auto_review";
const STATUS_OUTCOMES = new Map<string, CodexTurnOutcome>([
  ["completed", "completed"],
  ["failed", "failed"],
  ["interrupted", "interrupted"]
]);

/**
 * Runs one turn over a started App Server. The caller owns the process and its streams. The driver
 * decides the result only from turn/completed, or from the transport ending first.
 */
export function startCodexTurn(
  streams: AppServerStreams,
  request: CodexTurnRequest
): CodexTurnHandle {
  if (
    !Number.isSafeInteger(request.approvalTimeoutMs) ||
    request.approvalTimeoutMs <= 0
  ) {
    throw new RangeError("approvalTimeoutMs must be a positive safe integer");
  }
  const state: DriverState = {
    threadId: undefined,
    turnId: undefined,
    usage: undefined,
    startUsage: undefined,
    events: []
  };
  let phase: Phase = "initialize";
  let decided = false;
  let decide: (result: CodexTurnResult) => void = () => undefined;
  let markStarted: (turnId: string | undefined) => void = () => undefined;
  const result = new Promise<CodexTurnResult>((resolve) => {
    decide = resolve;
  });
  const started = new Promise<string | undefined>((resolve) => {
    markStarted = resolve;
  });
  const watch = createReadinessWatch();
  /** Aborted when the turn settles, so a readiness wait never outlives the turn. */
  const readinessEnd = new AbortController();

  function emit(event: CodexDriverEvent): void {
    state.events.push(event);
    request.onEvent?.(event);
  }

  function belongsToThread(
    payload: Record<string, unknown> | undefined
  ): boolean {
    const threadId = readString(payload?.threadId);
    return threadId !== undefined && threadId === state.threadId;
  }

  function settle(
    outcome: CodexTurnOutcome,
    detail?: string,
    record?: string,
    diagnostic?: string
  ): void {
    if (decided) return;
    decided = true;
    readinessEnd.abort();
    gate.endTurn();
    markStarted(state.turnId);
    decide({
      outcome,
      threadId: state.threadId,
      turnId: state.turnId,
      detail,
      record,
      diagnostic,
      usage: state.usage,
      startUsage: state.startUsage,
      events: [...state.events]
    });
  }

  const onTurnCompleted = (params: unknown): void => {
    const payload = readRecord(params);
    const turn = readRecord(payload?.turn);
    const turnId = readString(turn?.id);
    if (!belongsToThread(payload) || turnId === undefined) return;
    if (state.turnId !== undefined && state.turnId !== turnId) return;
    state.turnId = turnId;
    const status = readString(turn?.status) ?? "";
    const outcome = STATUS_OUTCOMES.get(status) ?? "unknown_status";
    settle(outcome, readString(readRecord(turn?.error)?.message));
  };

  const onTokenUsage = (params: unknown): void => {
    const payload = readRecord(params);
    // The running total of a resumed thread can arrive before the resume answers, so the thread is the request's own.
    // Only the total is taken from that window: the turn outcome still waits for the thread's answer.
    const threadId = state.threadId ?? request.threadId;
    if (threadId === undefined) return;
    if (readString(payload?.threadId) !== threadId) return;
    const usage = usageFromNotification(payload?.tokenUsage);
    if (usage !== undefined) state.usage = usage;
  };

  const onErrorNotification = (params: unknown): void => {
    const payload = readRecord(params);
    if (!belongsToThread(payload)) return;
    emit({
      kind: "error",
      message:
        readString(readRecord(payload?.error)?.message) ?? "unknown error",
      willRetry: payload?.willRetry === true
    });
  };

  const notifications = new Map<string, (params: unknown) => void>([
    ["turn/completed", onTurnCompleted],
    ["thread/tokenUsage/updated", onTokenUsage],
    ["error", onErrorNotification],
    [STARTUP_METHOD, (params) => watch.observe(STARTUP_METHOD, params)]
  ]);

  const gate = createApprovalGate({
    timeoutMs: request.approvalTimeoutMs,
    ask: request.onApproval,
    emit
  });
  const client = createAppServerClient({
    input: streams.input,
    output: streams.output,
    onNotification: (method, params) => notifications.get(method)?.(params),
    onServerRequest: (serverRequest) => gate.handle(serverRequest)
  });

  async function run(): Promise<void> {
    // The mark is taken before any request, so the notifications of this run are the only ones that count.
    const mark = watch.mark();
    phase = "initialize";
    await client.request("initialize", {
      clientInfo: { name: "marc", version: request.clientVersion },
      capabilities: { experimentalApi: true }
    });
    client.notify("initialized", {});
    phase = "trust";
    const trust = await readWorkspaceConfig(client, request.trustScope);
    const refusal = refusalOf(trust.decision);
    if (refusal !== undefined) throw refusal;
    phase = "open";
    const open = openRequestOf(request, trust.stdioServers);
    const threadId = idOf(
      await client.request(open.method, open.params),
      "thread"
    );
    if (threadId === undefined) {
      throw new Error(`${open.method} answered without a thread id`);
    }
    state.threadId = threadId;
    phase = "record";
    await request.onThreadId(threadId);
    phase = "ready";
    await awaitMarcReady({
      request: (method, params) => client.request(method, params),
      watch,
      threadId,
      since: mark,
      signal: readinessEnd.signal,
      ...clockOf(request.readiness)
    });
    phase = "turn";
    // The thread's total as the App Server reports it now: a TUI turn between the resume and this start is counted here.
    state.startUsage = state.usage;
    const turnRequest = {
      threadId,
      input: [{ type: "text", text: request.prompt, text_elements: [] }]
    };
    const turnId = idOf(
      await client.request("turn/start", turnRequest),
      "turn"
    );
    if (turnId === undefined) {
      throw new Error("turn/start answered without a turn id");
    }
    state.turnId = turnId;
    markStarted(turnId);
  }

  client.closed.then((end) => settle("transport_closed", describeEnd(end)));

  run().catch((error: unknown) => {
    const failure = failureOf(error, phase);
    settle(failure.outcome, failure.detail, failure.record, failure.diagnostic);
  });

  async function interrupt(): Promise<"sent" | "not_running"> {
    const { threadId, turnId } = state;
    if (decided || threadId === undefined || turnId === undefined) {
      return "not_running";
    }
    await client.request("turn/interrupt", { threadId, turnId });
    return "sent";
  }

  return { started, result, interrupt };
}

/**
 * The open of the turn. Both opens carry the supervisor marker of each stdio MCP server as a config override, so the
 * servers of the thread receive the run id. A resume sends config only when there is a marker to send.
 */
export function openRequestOf(
  request: CodexTurnRequest,
  stdioServers: readonly string[]
): OpenRequest {
  const shared = {
    cwd: request.cwd,
    approvalPolicy: APPROVAL_POLICY,
    approvalsReviewer: APPROVALS_REVIEWER,
    sandbox: request.sandbox
  };
  const markers = supervisorMarkerConfig(request.runId, stdioServers);
  if (request.threadId !== undefined) {
    const config = Object.keys(markers).length > 0 ? { config: markers } : {};
    return {
      method: "thread/resume",
      params: { threadId: request.threadId, ...shared, ...config }
    };
  }
  return {
    method: "thread/start",
    params: {
      ...shared,
      model: request.model,
      config: { model_reasoning_effort: request.reasoningEffort, ...markers }
    }
  };
}

function idOf(value: unknown, key: "thread" | "turn"): string | undefined {
  return readString(readRecord(readRecord(value)?.[key])?.id);
}
