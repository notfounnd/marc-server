/**
 * The App Server's WebSocket, reached through the native proxy's stdio. The proxy only forwards bytes, and the Unix
 * socket speaks RFC 6455: an HTTP Upgrade, then frames. This module performs the handshake and frames the messages, so
 * the JSON-RPC client above it is the same one the stdio transport uses.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import {
  createAppServerMessageClient,
  type AppServerClient,
  type AppServerHandlers,
  type AppServerMessageTransport,
  type MessageSink,
  type TransportEnd
} from "./codex-app-server-client.js";
import {
  encodeClientFrame,
  FrameReader,
  OPCODE,
  type WsEvent
} from "./codex-websocket-frame.js";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const HEAD_END = Buffer.from("\r\n\r\n");
const MAX_HEAD_BYTES = 8 * 1024;
const CLOSE_NORMAL = 1000;
const CLOSE_PROTOCOL = 1002;

export interface HostStreams {
  input: Readable;
  output: Writable;
}

export interface HostSocketOptions {
  /** Bounds the handshake. The caller bounds each request it sends after it. */
  timeoutMs: number;
  /** The source of the handshake key and the frame masks. The default is cryptographically random. */
  random?: (size: number) => Buffer;
}

export function acceptKeyOf(key: string): string {
  return createHash("sha1").update(`${key}${GUID}`).digest("base64");
}

/** The request that upgrades the connection. The path and the host are the ones the native socket accepts. */
export function handshakeRequest(key: string): string {
  return [
    "GET / HTTP/1.1",
    "Host: localhost",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Key: ${key}`,
    "Sec-WebSocket-Version: 13",
    "",
    ""
  ].join("\r\n");
}

function headerValue(
  lines: readonly string[],
  name: string
): string | undefined {
  const prefix = `${name.toLowerCase()}:`;
  const line = lines.find((candidate) =>
    candidate.toLowerCase().startsWith(prefix)
  );
  return line?.slice(prefix.length).trim();
}

/** The handshake checks, in order. Only a 101 response with the right Accept header passes. */
const HANDSHAKE_CHECKS: readonly {
  fault: string;
  passes: (lines: readonly string[], key: string) => boolean;
}[] = [
  {
    fault: "not_switching_protocols",
    passes: (lines) => /^HTTP\/1\.1 101(\s|$)/.test(lines[0] ?? "")
  },
  {
    fault: "bad_accept",
    passes: (lines, key) =>
      headerValue(lines, "Sec-WebSocket-Accept") === acceptKeyOf(key)
  }
];

/** The first check the response fails, or undefined when it is a valid upgrade for this key. */
export function handshakeFault(head: string, key: string): string | undefined {
  const lines = head.split("\r\n");
  return HANDSHAKE_CHECKS.find((check) => !check.passes(lines, key))?.fault;
}

interface HeadRead {
  head: string;
  /** Bytes that followed the head in the same chunk: the first frames, if the server sent any. */
  rest: Buffer;
}

/** Reads the response head. Undefined when the stream ends, fails, or the head does not arrive in time. */
function readHead(
  input: Readable,
  timeoutMs: number
): Promise<HeadRead | undefined> {
  return new Promise((resolve) => {
    let received = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => finish(undefined), timeoutMs);

    function finish(result: HeadRead | undefined): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      input.off("data", onData);
      input.off("end", onGone);
      input.off("close", onGone);
      input.pause();
      resolve(result);
    }

    function onGone(): void {
      finish(undefined);
    }

    function onData(chunk: Buffer): void {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf(HEAD_END);
      if (end === -1 && received.length > MAX_HEAD_BYTES) {
        finish(undefined);
        return;
      }
      if (end === -1) return;
      finish({
        head: received.subarray(0, end).toString("latin1"),
        rest: Buffer.from(received.subarray(end + HEAD_END.length))
      });
    }

    input.on("data", onData);
    input.on("end", onGone);
    input.on("close", onGone);
    // The error listener stays for good: a stream that fails after the handshake must not crash the daemon.
    input.on("error", onGone);
  });
}

function closeCodePayload(code: number): Buffer {
  return Buffer.from([code >> 8, code & 0xff]);
}

/**
 * The message transport over an upgraded connection. A server frame becomes a message, a ping gets its pong, and a close
 * gets its close. A fault closes the connection with 1002 and reports a protocol error.
 */
function socketTransport(
  streams: HostStreams,
  rest: Buffer,
  random: (size: number) => Buffer
): AppServerMessageTransport {
  const { input, output } = streams;
  const reader = new FrameReader();
  let sink: MessageSink | undefined;
  let ended = false;

  function write(opcode: number, payload: Buffer): void {
    output.write(encodeClientFrame(opcode, payload, random(4)));
  }

  function closeSocket(): void {
    ended = true;
    input.off("data", onData);
    input.off("end", onEof);
  }

  function end(reason: TransportEnd): void {
    if (ended) return;
    closeSocket();
    sink?.onEnd(reason);
  }

  function onData(chunk: Buffer): void {
    deliver(reader.push(chunk));
  }

  function onEof(): void {
    end({ kind: "eof" });
  }

  function onError(error: Error): void {
    end({ kind: "stream_error", detail: error.message });
  }

  const dispatch: {
    [K in WsEvent["kind"]]: (event: Extract<WsEvent, { kind: K }>) => void;
  } = {
    text: (event) => sink?.onText(event.text),
    ping: (event) => write(OPCODE.pong, event.payload),
    pong: () => undefined,
    close: (event) => {
      write(OPCODE.close, event.payload);
      end({ kind: "eof" });
    },
    fault: (event) => {
      write(OPCODE.close, closeCodePayload(CLOSE_PROTOCOL));
      end({ kind: "protocol_error", detail: event.detail });
    }
  };

  function deliver(events: WsEvent[]): void {
    for (const event of events) {
      if (ended) return;
      (dispatch[event.kind] as (value: WsEvent) => void)(event);
    }
  }

  return {
    attach(next) {
      sink = next;
      input.on("data", onData);
      input.on("end", onEof);
      input.on("error", onError);
      output.on("error", onError);
      input.resume();
      deliver(reader.push(rest));
    },
    send(text) {
      if (ended) return;
      write(OPCODE.text, Buffer.from(text, "utf8"));
    },
    stop() {
      if (ended) return;
      write(OPCODE.close, closeCodePayload(CLOSE_NORMAL));
      closeSocket();
    }
  };
}

/**
 * Opens the App Server's WebSocket through the proxy and returns a JSON-RPC client over it. Undefined when the handshake
 * fails, times out, or the stream ends first; the caller then stops the proxy. It rejects, with the reason, when the
 * handshake write fails.
 */
export async function openHostClient(
  streams: HostStreams,
  handlers: AppServerHandlers,
  options: HostSocketOptions
): Promise<AppServerClient | undefined> {
  const random: (size: number) => Buffer =
    options.random ?? ((size) => randomBytes(size));
  const key = random(16).toString("base64");
  // A write error during the handshake rejects at once, with its reason. The listener stays for good, so an error
  // after the handshake is a settled rejection that nobody awaits, and it cannot crash the daemon.
  const writeFailed = new Promise<never>((_, reject) => {
    streams.output.on("error", (error: Error) => {
      reject(new Error(`the handshake write failed: ${error.message}`));
    });
  });
  streams.output.write(handshakeRequest(key));
  const read = await Promise.race([
    readHead(streams.input, options.timeoutMs),
    writeFailed
  ]);
  if (read === undefined) return undefined;
  if (handshakeFault(read.head, key) !== undefined) return undefined;
  return createAppServerMessageClient({
    transport: socketTransport(streams, read.rest, random),
    onNotification: handlers.onNotification,
    onServerRequest: handlers.onServerRequest
  });
}
