import type {
  ServerRequest,
  ServerRequestReply
} from "./codex-app-server-client.js";
import {
  readRecord,
  readString,
  type ApprovalDecision,
  type ApprovalKind,
  type ApprovalReason,
  type ApprovalSummary,
  type CodexDriverEvent,
  type RpcId
} from "./codex-app-server-types.js";
import { redactedPreview } from "./codex-approval-text.js";

/** JSON-RPC "method not found": the answer to a server request mARC does not handle. */
const METHOD_NOT_FOUND = -32601;

type Params = Record<string, unknown>;
type Gate = { ask: true } | { ask: false; reason: ApprovalReason };

interface FieldSummary {
  name: string;
  type: string;
  required: boolean;
}

/** What differs between the approval methods: the summary, the gate, and the reply shape. */
export interface ApprovalContract {
  kind: ApprovalKind;
  summarize: (params: Params) => Readonly<Record<string, unknown>>;
  gate: (params: Params) => Gate;
  reply: (decision: ApprovalDecision) => Record<string, unknown>;
}

const ASK: Gate = { ask: true };
const deny = (reason: ApprovalReason): Gate => ({ ask: false, reason });

export const CONTRACTS: ReadonlyMap<string, ApprovalContract> = new Map<
  string,
  ApprovalContract
>([
  [
    "item/commandExecution/requestApproval",
    {
      kind: "command",
      summarize: (params) => ({
        commandPreview: redactedPreview(params.command),
        cwd: readString(params.cwd),
        reason: readString(params.reason)
      }),
      gate: (params) =>
        offersAccept(params.availableDecisions)
          ? ASK
          : deny("accept_not_offered"),
      reply: (decision) => ({ decision })
    }
  ],
  [
    "item/fileChange/requestApproval",
    {
      kind: "file_change",
      summarize: (params) => ({
        reason: readString(params.reason),
        grantRoot: readString(params.grantRoot)
      }),
      gate: () => ASK,
      reply: (decision) => ({ decision })
    }
  ],
  [
    "mcpServer/elicitation/request",
    {
      kind: "mcp_elicitation",
      summarize: (params) => {
        const meta = readRecord(params._meta);
        return {
          serverName: readString(params.serverName),
          toolName: readString(meta?.tool_name),
          mode: readString(params.mode),
          messagePreview: redactedPreview(params.message),
          paramsPreview: redactedPreview(meta?.tool_params_display),
          fields: fieldsOf(readRecord(params.requestedSchema))
        };
      },
      gate: elicitationGate,
      reply: (decision) =>
        decision === "accept"
          ? { action: "accept", content: {} }
          : { action: "decline", content: null }
    }
  ]
]);

/** No list means the server did not restrict the choices. A list without accept leaves no accept to give. */
function offersAccept(availableDecisions: unknown): boolean {
  if (!Array.isArray(availableDecisions)) return true;
  return availableDecisions.includes("accept");
}

/**
 * Form mode without required fields can be accepted with empty content. Any other shape asks for input
 * that mARC does not collect, so it is declined without reaching the human.
 */
function elicitationGate(params: Params): Gate {
  if (params.mode !== "form") return deny("elicitation_mode_unsupported");
  if (requiredListOf(readRecord(params.requestedSchema)).length > 0) {
    return deny("elicitation_input_required");
  }
  return ASK;
}

function requiredListOf(schema: Params | undefined): unknown[] {
  const required = schema?.required;
  return Array.isArray(required) ? required : [];
}

/** Field names and types only. Defaults and values stay out of the summary. */
function fieldsOf(schema: Params | undefined): FieldSummary[] {
  const properties = readRecord(schema?.properties) ?? {};
  const required = new Set(requiredListOf(schema));
  return Object.entries(properties).map(([name, spec]) => ({
    name,
    type: typeOf(spec),
    required: required.has(name)
  }));
}

function typeOf(spec: unknown): string {
  const record = readRecord(spec);
  const type = readString(record?.type);
  if (type !== undefined) return type;
  return Array.isArray(record?.enum) ? "enum" : "unknown";
}

export interface ApprovalGateOptions {
  /** How long the human has to answer one request. Required, with no default. */
  timeoutMs: number;
  /**
   * Answers one request. The signal is aborted whenever the gate closes the request, for any reason, so the
   * owner of the request closes it too. The abort reason is the ApprovalReason that closed the request.
   */
  ask: (
    summary: ApprovalSummary,
    closing: AbortSignal
  ) => Promise<ApprovalDecision> | ApprovalDecision;
  emit: (event: CodexDriverEvent) => void;
}

export interface ApprovalGate {
  handle: (request: ServerRequest) => Promise<ServerRequestReply>;
  /**
   * Declines every pending approval and every later one. A reply that arrives after this is ignored.
   */
  endTurn: () => void;
}

interface Pending {
  nativeId: RpcId;
  method: string;
  contract: ApprovalContract;
  timer: ReturnType<typeof setTimeout>;
  closing: AbortController;
  resolve: (reply: ServerRequestReply) => void;
}

/** A key that keeps the number 1 and the string "1" apart. */
export function keyOf(id: RpcId): string {
  return `${typeof id}:${id}`;
}

export function createApprovalGate(options: ApprovalGateOptions): ApprovalGate {
  const pending = new Map<string, Pending>();
  const settled = new Map<string, RpcId>();
  let turnEnded = false;

  function declinedAtOnce(
    request: ServerRequest,
    contract: ApprovalContract,
    reason: ApprovalReason
  ): Promise<ServerRequestReply> {
    options.emit({
      kind: "approval",
      method: request.method,
      nativeId: request.id,
      decision: "decline",
      reason
    });
    return Promise.resolve({ result: contract.reply("decline") });
  }

  function refusedAsUnhandled(
    request: ServerRequest
  ): Promise<ServerRequestReply> {
    options.emit({
      kind: "unhandled_server_request",
      method: request.method,
      nativeId: request.id
    });
    return Promise.resolve({
      error: {
        code: METHOD_NOT_FOUND,
        message: "mARC does not handle this server request"
      }
    });
  }

  function reportLate(key: string, reason: ApprovalReason): void {
    const nativeId = settled.get(key);
    if (reason !== "answered" || nativeId === undefined) return;
    options.emit({ kind: "approval_late_reply_ignored", nativeId });
  }

  function settle(
    key: string,
    decision: ApprovalDecision,
    reason: ApprovalReason
  ): void {
    const entry = pending.get(key);
    if (entry === undefined) {
      reportLate(key, reason);
      return;
    }
    pending.delete(key);
    clearTimeout(entry.timer);
    settled.set(key, entry.nativeId);
    entry.closing.abort(reason);
    options.emit({
      kind: "approval",
      method: entry.method,
      nativeId: entry.nativeId,
      decision,
      reason
    });
    entry.resolve({ result: entry.contract.reply(decision) });
  }

  function askHuman(
    request: ServerRequest,
    contract: ApprovalContract,
    params: Params
  ): Promise<ServerRequestReply> {
    const key = keyOf(request.id);
    const summary: ApprovalSummary = {
      kind: contract.kind,
      method: request.method,
      nativeId: request.id,
      threadId: readString(params.threadId),
      turnId: readString(params.turnId),
      detail: contract.summarize(params)
    };
    return new Promise((resolve) => {
      const timer = setTimeout(
        () => settle(key, "decline", "deadline"),
        options.timeoutMs
      );
      const closing = new AbortController();
      pending.set(key, {
        nativeId: request.id,
        method: request.method,
        contract,
        timer,
        closing,
        resolve
      });
      Promise.resolve()
        .then(() => options.ask(summary, closing.signal))
        .then(
          (decision) =>
            settle(
              key,
              decision === "accept" ? "accept" : "decline",
              "answered"
            ),
          () => settle(key, "decline", "callback_failed")
        );
    });
  }

  function handle(request: ServerRequest): Promise<ServerRequestReply> {
    const contract = CONTRACTS.get(request.method);
    if (contract === undefined) return refusedAsUnhandled(request);
    const params = readRecord(request.params);
    if (params === undefined) {
      return declinedAtOnce(request, contract, "malformed_request");
    }
    if (turnEnded) return declinedAtOnce(request, contract, "after_turn");
    const verdict = contract.gate(params);
    if (!verdict.ask) return declinedAtOnce(request, contract, verdict.reason);
    return askHuman(request, contract, params);
  }

  function endTurn(): void {
    turnEnded = true;
    for (const key of [...pending.keys()]) settle(key, "decline", "turn_ended");
  }

  return { handle, endTurn };
}
