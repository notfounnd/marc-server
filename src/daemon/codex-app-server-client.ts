import { createInterface, type Interface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { readId, readRecord, type RpcId } from "./codex-app-server-types.js";

/** An error response from the App Server, as its JSON-RPC envelope carries it. */
export class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data: unknown) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

/** Why the stream ended. Everything except local_close is a failure the caller must report. */
export type TransportEnd =
  | { kind: "eof" }
  | { kind: "stream_error"; detail: string }
  | { kind: "protocol_error"; detail: string }
  | { kind: "local_close" };

/**
 * Rejects every request still waiting when the stream ends, so an unanswered request is never read as
 * a success.
 */
export class TransportClosedError extends Error {
  readonly end: TransportEnd;

  constructor(end: TransportEnd) {
    super(`transport closed: ${end.kind}`);
    this.name = "TransportClosedError";
    this.end = end;
  }
}

/** The answer to a server request: a result, or a JSON-RPC error. */
export type ServerRequestReply =
  | { result: unknown }
  | { error: { code: number; message: string } };

/** A request the App Server sent to this client. It must be answered under the same id. */
export interface ServerRequest {
  id: RpcId;
  method: string;
  params: unknown;
}

/**
 * The streams of an App Server the caller started. The client never spawns the server and never ends
 * these streams.
 */
export interface AppServerStreams {
  /** The server's stdout: JSONL messages from the server. */
  input: Readable;
  /** The server's stdin: JSONL messages to the server. */
  output: Writable;
}

/** What the client does with what the server sends it. */
export interface AppServerHandlers {
  onNotification: (method: string, params: unknown) => void;
  /** Undefined means no reply: the request stays open for another client to answer. */
  onServerRequest: (
    request: ServerRequest
  ) => Promise<ServerRequestReply | undefined>;
}

export type AppServerClientOptions = AppServerStreams & AppServerHandlers;

/** What a transport hands the client: one text per message, then the reason the stream ended. */
export interface MessageSink {
  onText: (text: string) => void;
  onEnd: (end: TransportEnd) => void;
}

/**
 * The framing under the client: one JSON text per message. JSONL over stdio and WebSocket frames both fit it, so the
 * request and notification logic is the same over either one.
 */
export interface AppServerMessageTransport {
  /** Starts delivering messages to the sink, in order. The client calls it once. */
  attach: (sink: MessageSink) => void;
  /** Sends one JSON text as one message. */
  send: (text: string) => void;
  /** Stops reading. It does not end the caller's streams. */
  stop: () => void;
}

export type AppServerMessageClientOptions = AppServerHandlers & {
  transport: AppServerMessageTransport;
};

/** The JSONL framing over stdio: one message per line, in and out. */
export function linesTransport(
  streams: AppServerStreams
): AppServerMessageTransport {
  let lines: Interface | undefined;
  return {
    attach(sink) {
      lines = createInterface({ input: streams.input, crlfDelay: Infinity });
      lines.on("line", (line) => sink.onText(line));
      lines.on("close", () => sink.onEnd({ kind: "eof" }));
      const fail = (error: Error) =>
        sink.onEnd({ kind: "stream_error", detail: error.message });
      streams.input.on("error", fail);
      streams.output.on("error", fail);
    },
    send(text) {
      streams.output.write(`${text}\n`);
    },
    stop() {
      lines?.close();
    }
  };
}

export interface AppServerClient {
  request: (method: string, params: unknown) => Promise<unknown>;
  notify: (method: string, params: unknown) => void;
  /** Stops reading and rejects what waits. It does not end the caller's streams. */
  close: () => void;
  /** Resolves once, with the reason the stream ended. */
  closed: Promise<TransportEnd>;
}

type Envelope = Record<string, unknown>;
type MessageKind = "response" | "notification" | "server_request" | "invalid";

interface Waiting {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

const INTERNAL_ERROR = -32603;

function parseLine(line: string): Envelope | undefined {
  try {
    return readRecord(JSON.parse(line));
  } catch {
    return undefined;
  }
}

/** Classifies a message by the fields JSON-RPC gives it. */
function kindOf(message: Envelope): MessageKind {
  const hasMethod = typeof message.method === "string";
  const hasId = message.id !== undefined;
  if (hasMethod && hasId) return "server_request";
  if (hasMethod) return "notification";
  if (hasId && ("result" in message || "error" in message)) return "response";
  return "invalid";
}

function errorOf(value: unknown): RpcError {
  const error = readRecord(value);
  const code = typeof error?.code === "number" ? error.code : INTERNAL_ERROR;
  const message =
    typeof error?.message === "string" ? error.message : "unknown error";
  return new RpcError(code, message, error?.data);
}

/** A JSON-RPC client over a pair of JSONL streams, the stdio framing of the App Server. */
export function createAppServerClient(
  options: AppServerClientOptions
): AppServerClient {
  return createAppServerMessageClient({
    transport: linesTransport(options),
    onNotification: options.onNotification,
    onServerRequest: options.onServerRequest
  });
}

/**
 * A JSON-RPC client over a message transport. It correlates requests by id, answers the server's requests under the
 * same id, and ends every waiting request when the stream ends.
 */
export function createAppServerMessageClient(
  options: AppServerMessageClientOptions
): AppServerClient {
  const waiting = new Map<RpcId, Waiting>();
  let nextId = 1;
  let ended: TransportEnd | undefined;
  let resolveClosed: (end: TransportEnd) => void = () => undefined;
  const closed = new Promise<TransportEnd>((resolve) => {
    resolveClosed = resolve;
  });

  function finish(end: TransportEnd): void {
    if (ended !== undefined) return;
    ended = end;
    options.transport.stop();
    const error = new TransportClosedError(end);
    for (const pending of waiting.values()) pending.reject(error);
    waiting.clear();
    resolveClosed(end);
  }

  function send(message: Envelope): boolean {
    if (ended !== undefined) return false;
    options.transport.send(JSON.stringify(message));
    return true;
  }

  function onResponse(message: Envelope): void {
    const id = readId(message.id);
    const pending = id === undefined ? undefined : waiting.get(id);
    if (id === undefined || pending === undefined) return;
    waiting.delete(id);
    if (message.error === undefined) {
      pending.resolve(message.result);
      return;
    }
    pending.reject(errorOf(message.error));
  }

  function onServerRequest(message: Envelope): void {
    const id = readId(message.id);
    const method = message.method;
    if (id === undefined || typeof method !== "string") {
      finish({ kind: "protocol_error", detail: "unreadable message" });
      return;
    }
    const request: ServerRequest = { id, method, params: message.params };
    // The handler runs at once, in the order the lines arrive. A deferred call would let a later
    // notification, such as turn/completed, settle the turn before this request is registered.
    let reply: Promise<ServerRequestReply | undefined>;
    try {
      reply = Promise.resolve(options.onServerRequest(request));
    } catch (error) {
      reply = Promise.reject(error);
    }
    reply.then(
      (answer) => {
        if (answer === undefined) return;
        send({ id, ...answer });
      },
      () =>
        send({ id, error: { code: INTERNAL_ERROR, message: "internal error" } })
    );
  }

  function onNotification(message: Envelope): void {
    options.onNotification(String(message.method), message.params);
  }

  const handlers: Readonly<Record<MessageKind, (message: Envelope) => void>> = {
    response: onResponse,
    notification: onNotification,
    server_request: onServerRequest,
    invalid: () =>
      finish({ kind: "protocol_error", detail: "unreadable message" })
  };

  function onLine(line: string): void {
    const message = parseLine(line);
    if (message === undefined) {
      finish({ kind: "protocol_error", detail: "unreadable message" });
      return;
    }
    handlers[kindOf(message)](message);
  }

  options.transport.attach({ onText: onLine, onEnd: finish });

  return {
    request(method, params) {
      if (ended !== undefined) {
        return Promise.reject(new TransportClosedError(ended));
      }
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        send({ id, method, params });
      });
    },
    notify(method, params) {
      send({ method, params });
    },
    close() {
      finish({ kind: "local_close" });
    },
    closed
  };
}
