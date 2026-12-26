/**
 * The failure of a turn that the driver runs over the App Server. Each phase of the driver has its own outcome when it
 * fails. The readiness refusal of mARC and the missing capability keep their own outcomes.
 */
import {
  RpcError,
  TransportClosedError,
  type TransportEnd
} from "./codex-app-server-client.js";
import { TrustRefusal } from "./codex-app-server-trust.js";
import type { CodexTurnOutcome } from "./codex-app-server-types.js";
import { ReadinessRefusal } from "./codex-mcp-readiness.js";

export type Phase =
  | "initialize"
  | "trust"
  | "open"
  | "record"
  | "ready"
  | "turn";

export interface Failure {
  outcome: CodexTurnOutcome;
  detail: string;
  /** The fixed text the turn record keeps. Only the readiness gate sets it; raw server text never reaches the record. */
  record?: string;
  /** The sanitized App Server text of a readiness refusal, for the daemon log only. */
  diagnostic?: string;
}

const ACTIVE_WRITER_CODE = -32600;
const ACTIVE_WRITER_TEXT = "already has an active writer";
/** The JSON-RPC answer to a method the App Server does not have: the version is too old for it. */
const METHOD_NOT_FOUND_CODE = -32601;

const PHASE_FAILURES: Readonly<Record<Phase, CodexTurnOutcome>> = {
  initialize: "initialize_failed",
  trust: "trust_unreadable",
  open: "thread_open_failed",
  record: "thread_id_not_recorded",
  ready: "required_mcp_failed",
  turn: "turn_start_failed"
};

export function failureOf(error: unknown, phase: Phase): Failure {
  if (error instanceof TransportClosedError) {
    return { outcome: "transport_closed", detail: describeEnd(error.end) };
  }
  if (error instanceof TrustRefusal) {
    return { outcome: error.outcome, detail: error.message };
  }
  if (error instanceof RpcError && isActiveWriter(error)) {
    return { outcome: "active_writer", detail: error.message };
  }
  if (error instanceof ReadinessRefusal) {
    return {
      outcome: error.outcome,
      detail: error.message,
      record: error.message,
      diagnostic: error.diagnostic
    };
  }
  if (error instanceof RpcError && error.code === METHOD_NOT_FOUND_CODE) {
    return { outcome: "capability_missing", detail: error.message };
  }
  const detail = error instanceof Error ? error.message : String(error);
  return { outcome: PHASE_FAILURES[phase], detail };
}

function isActiveWriter(error: RpcError): boolean {
  return (
    error.code === ACTIVE_WRITER_CODE &&
    error.message.includes(ACTIVE_WRITER_TEXT)
  );
}

export function describeEnd(end: TransportEnd): string {
  if (end.kind === "stream_error" || end.kind === "protocol_error") {
    return `${end.kind}: ${end.detail}`;
  }
  return end.kind;
}
