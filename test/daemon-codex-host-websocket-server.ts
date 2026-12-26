import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PassThrough, type Readable, type Writable } from "node:stream";
import type { HostStreams } from "../src/daemon/codex-host-websocket.js";
import { OPCODE } from "../src/daemon/codex-websocket-frame.js";

/** The fake App Server of the WebSocket tests: a handshake and frames over a pair of streams, with no network. */

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const BYTE = 0x2a;
/** Every random byte the client draws is 0x2a, so the handshake key and the frame masks are known. */
export const fixedRandom = (size: number): Buffer => Buffer.alloc(size, BYTE);
export const KEY = Buffer.alloc(16, BYTE).toString("base64");
export const ACCEPT = createHash("sha1")
  .update(`${KEY}${GUID}`)
  .digest("base64");
export const MASK = Buffer.alloc(4, BYTE);
export const OK_STATUS = "HTTP/1.1 101 Switching Protocols";
export const EXPECTED_HEAD = [
  "GET / HTTP/1.1",
  "Host: localhost",
  "Upgrade: websocket",
  "Connection: Upgrade",
  `Sec-WebSocket-Key: ${KEY}`,
  "Sec-WebSocket-Version: 13",
  "",
  ""
].join("\r\n");

export const RESULTS: Record<string, unknown> = {
  initialize: { userAgent: "fake-app-server" },
  "config/read": { config: {}, origins: {}, layers: [] }
};

/** The client's frames, as the fake server decodes them: masked, with the length the header declares. */
export interface ClientFrame {
  opcode: number;
  mask: Buffer;
  payload: Buffer;
}

export interface FakeServer {
  head: string | undefined;
  frames: ClientFrame[];
  send: (bytes: Buffer) => void;
}

const EXTRA_LENGTH_BYTES: Partial<Record<number, number>> = { 126: 2, 127: 8 };
const READ_LENGTH: Partial<Record<number, (buffer: Buffer) => number>> = {
  126: (buffer) => buffer.readUInt16BE(2),
  127: (buffer) => Number(buffer.readBigUInt64BE(2))
};

export function unmask(masked: Buffer, mask: Buffer): Buffer {
  const plain = Buffer.alloc(masked.length);
  for (let index = 0; index < masked.length; index += 1) {
    plain[index] = masked[index] ^ mask[index % 4];
  }
  return plain;
}

/** A server text frame. The test's messages stay under 126 bytes, so the header is the 7-bit length. */
function serverText(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  assert.ok(payload.length <= 125);
  return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
}

const REPLIES: Partial<
  Record<number, (frame: ClientFrame, output: Writable) => void>
> = {
  [OPCODE.text]: (frame, output) => {
    const request = JSON.parse(frame.payload.toString("utf8")) as {
      id: number;
      method: string;
    };
    const result = RESULTS[request.method];
    output.write(serverText(JSON.stringify({ id: request.id, result })));
  }
};

/** Reads the client's bytes as frames, waiting for each one to be complete, and records them. */
async function consume(
  input: Readable,
  output: Writable,
  served: FakeServer
): Promise<void> {
  const chunks = input[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0);
  async function need(size: number): Promise<void> {
    while (buffer.length < size) {
      const next = await chunks.next();
      buffer = Buffer.concat([buffer, next.value as Buffer]);
    }
  }
  await need(EXPECTED_HEAD.length);
  served.head = buffer.subarray(0, EXPECTED_HEAD.length).toString("latin1");
  buffer = buffer.subarray(EXPECTED_HEAD.length);
  for (;;) {
    await need(2);
    const code = buffer[1] & 0x7f;
    const headerSize = 2 + (EXTRA_LENGTH_BYTES[code] ?? 0) + 4;
    await need(headerSize);
    const length = READ_LENGTH[code]?.(buffer) ?? code;
    await need(headerSize + length);
    const opcode = buffer[0] & 0x0f;
    const mask = Buffer.from(buffer.subarray(headerSize - 4, headerSize));
    const payload = unmask(
      buffer.subarray(headerSize, headerSize + length),
      mask
    );
    buffer = buffer.subarray(headerSize + length);
    const frame: ClientFrame = { opcode, mask, payload };
    served.frames.push(frame);
    REPLIES[frame.opcode]?.(frame, output);
  }
}

/** A fake App Server on the far side of a pair of streams. It answers the handshake at once and records the frames. */
export function fakeServer(
  streams: HostStreams,
  status: string,
  accept: string
): FakeServer {
  const served: FakeServer = {
    head: undefined,
    frames: [],
    send: (bytes) => {
      streams.output.write(bytes);
    }
  };
  streams.output.write(
    `${status}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  consume(streams.input, streams.output, served).catch(() => undefined);
  return served;
}

export function pipes(): { client: HostStreams; server: HostStreams } {
  const toClient = new PassThrough();
  const toServer = new PassThrough();
  return {
    client: { input: toClient, output: toServer },
    server: { input: toServer, output: toClient }
  };
}
