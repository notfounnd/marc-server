/**
 * RFC 6455 frames for the App Server's WebSocket. A client frame is masked and a server frame must not be. The reader
 * keeps a partial frame between chunks and reports anything it cannot read as a fault, never as a guess.
 */

export const OPCODE = {
  continuation: 0,
  text: 1,
  binary: 2,
  close: 8,
  ping: 9,
  pong: 10
} as const;

/** The largest message the client accepts, so a declared length cannot exhaust memory. */
export const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;

const FIN_BIT = 0x80;
const MASK_BIT = 0x80;
const RESERVED_BITS = 0x70;
const OPCODE_BITS = 0x0f;
const LENGTH_BITS = 0x7f;
const SHORT_MAX = 125;
const MEDIUM_MAX = 0xffff;
const CONTROL_MIN = 8;
const EXTRA_LENGTH_BYTES: Partial<Record<number, number>> = { 126: 2, 127: 8 };
const READ_EXTENDED_LENGTH: Partial<
  Record<number, (buffer: Buffer) => bigint>
> = {
  126: (buffer) => BigInt(buffer.readUInt16BE(2)),
  127: (buffer) => buffer.readBigUInt64BE(2)
};

export interface WsFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
}

export type WsEvent =
  | { kind: "text"; text: string }
  | { kind: "ping"; payload: Buffer }
  | { kind: "pong" }
  | { kind: "close"; payload: Buffer }
  | { kind: "fault"; detail: string };

/** Encodes one client frame. A client masks every frame, so the mask is always written. */
export function encodeClientFrame(
  opcode: number,
  payload: Buffer,
  mask: Buffer,
  fin = true
): Buffer {
  if (mask.length !== 4) throw new RangeError("a frame mask has 4 bytes");
  const { code, extra } = lengthFieldOf(payload.length);
  const masked = Buffer.alloc(payload.length);
  for (let index = 0; index < payload.length; index += 1) {
    masked[index] = payload[index] ^ mask[index % 4];
  }
  const first = (fin ? FIN_BIT : 0) | opcode;
  return Buffer.concat([
    Buffer.from([first, MASK_BIT | code]),
    extra,
    mask,
    masked
  ]);
}

function lengthFieldOf(length: number): { code: number; extra: Buffer } {
  if (length <= SHORT_MAX) return { code: length, extra: Buffer.alloc(0) };
  if (length <= MEDIUM_MAX) {
    const extra = Buffer.alloc(2);
    extra.writeUInt16BE(length);
    return { code: 126, extra };
  }
  const extra = Buffer.alloc(8);
  extra.writeBigUInt64BE(BigInt(length));
  return { code: 127, extra };
}

type Decoded =
  | { status: "incomplete" }
  | { status: "fault"; detail: string }
  | { status: "frame"; frame: WsFrame; size: number };

const INCOMPLETE: Decoded = { status: "incomplete" };

function decodeFault(detail: string): Decoded {
  return { status: "fault", detail };
}

/** Reads one server frame from the head of the buffer. */
function decodeFrame(buffer: Buffer): Decoded {
  if (buffer.length < 2) return INCOMPLETE;
  const first = buffer[0];
  const second = buffer[1];
  if ((first & RESERVED_BITS) !== 0)
    return decodeFault("reserved bits are set");
  if ((second & MASK_BIT) !== 0) return decodeFault("server frame is masked");
  const code = second & LENGTH_BITS;
  const headerSize = 2 + (EXTRA_LENGTH_BYTES[code] ?? 0);
  if (buffer.length < headerSize) return INCOMPLETE;
  const declared = READ_EXTENDED_LENGTH[code]?.(buffer) ?? BigInt(code);
  if (declared > BigInt(MAX_MESSAGE_BYTES)) {
    return decodeFault("frame exceeds the message limit");
  }
  const length = Number(declared);
  const opcode = first & OPCODE_BITS;
  const fin = (first & FIN_BIT) !== 0;
  if (opcode >= CONTROL_MIN && (!fin || length > SHORT_MAX)) {
    return decodeFault("control frame is fragmented or longer than 125 bytes");
  }
  const size = headerSize + length;
  if (buffer.length < size) return INCOMPLETE;
  const payload = Buffer.from(buffer.subarray(headerSize, size));
  return { status: "frame", frame: { fin, opcode, payload }, size };
}

interface Assembly {
  /** The parts of a fragmented text message, from its first frame on. */
  parts?: Buffer[];
  bytes: number;
}

type FrameHandler = (frame: WsFrame, assembly: Assembly) => WsEvent[];

function failure(detail: string): WsEvent {
  return { kind: "fault", detail };
}

function onText(frame: WsFrame, assembly: Assembly): WsEvent[] {
  if (assembly.parts !== undefined) {
    return [failure("a text frame started inside a fragmented message")];
  }
  if (frame.fin)
    return [{ kind: "text", text: frame.payload.toString("utf8") }];
  assembly.parts = [frame.payload];
  assembly.bytes = frame.payload.length;
  return [];
}

function onContinuation(frame: WsFrame, assembly: Assembly): WsEvent[] {
  if (assembly.parts === undefined) {
    return [failure("a continuation frame has no message to continue")];
  }
  const bytes = assembly.bytes + frame.payload.length;
  if (bytes > MAX_MESSAGE_BYTES) {
    return [failure("the fragmented message exceeds the limit")];
  }
  assembly.parts.push(frame.payload);
  assembly.bytes = bytes;
  if (!frame.fin) return [];
  const text = Buffer.concat(assembly.parts).toString("utf8");
  assembly.parts = undefined;
  assembly.bytes = 0;
  return [{ kind: "text", text }];
}

/** The handler of each opcode. Anything not listed is a fault, so the reader never skips a frame. */
const FRAME_HANDLERS: Partial<Record<number, FrameHandler>> = {
  [OPCODE.continuation]: onContinuation,
  [OPCODE.text]: onText,
  [OPCODE.binary]: () => [failure("binary frames are not used")],
  [OPCODE.close]: (frame) => [{ kind: "close", payload: frame.payload }],
  [OPCODE.ping]: (frame) => [{ kind: "ping", payload: frame.payload }],
  [OPCODE.pong]: () => [{ kind: "pong" }]
};

const unknownOpcode: FrameHandler = (frame) => [
  failure(`unknown opcode ${frame.opcode}`)
];

/** Turns the server's bytes into events. It keeps a partial frame and a partial message between chunks. */
export class FrameReader {
  private buffer: Buffer = Buffer.alloc(0);
  private readonly assembly: Assembly = { bytes: 0 };
  private failed = false;

  push(chunk: Buffer): WsEvent[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const events: WsEvent[] = [];
    for (let step = this.next(); step !== undefined; step = this.next()) {
      events.push(...step);
    }
    return events;
  }

  private next(): WsEvent[] | undefined {
    if (this.failed) return undefined;
    const decoded = decodeFrame(this.buffer);
    if (decoded.status === "incomplete") return undefined;
    if (decoded.status === "fault") return this.fail(decoded.detail);
    this.buffer = this.buffer.subarray(decoded.size);
    const handler = FRAME_HANDLERS[decoded.frame.opcode] ?? unknownOpcode;
    const events = handler(decoded.frame, this.assembly);
    if (events.some((event) => event.kind === "fault")) this.failed = true;
    return events;
  }

  private fail(detail: string): WsEvent[] {
    this.failed = true;
    this.buffer = Buffer.alloc(0);
    return [failure(detail)];
  }
}
