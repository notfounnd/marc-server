// The App Server side of the WebSocket that the host fixture serves. The native App Server speaks RFC 6455 on its
// socket: an HTTP Upgrade, then frames whose client side is masked and whose server side is not. This module keeps that
// boundary, so a client that sends JSON lines instead of frames is refused. Test-only.
import { createHash } from "node:crypto";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const HEAD_END = Buffer.from("\r\n\r\n");
const REQUEST_LINE = /^GET \S+ HTTP\/1\.1$/;
const KEY_PATTERN = /^[A-Za-z0-9+/]{22}==$/;
const MAX_HEAD_BYTES = 8 * 1024;
const MAX_FRAME_BYTES = 1024 * 1024;
const SHORT_MAX = 125;
const OPCODE = {
  continuation: 0,
  text: 1,
  binary: 2,
  close: 8,
  ping: 9,
  pong: 10
};
const CLOSE_NORMAL = 1000;
const CLOSE_PROTOCOL = 1002;
const REFUSAL =
  "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
const WAIT = { status: "wait" };
const FAULT = { status: "fault" };

/** The client's headers as lower-case names. */
function headersOf(lines) {
  const pairs = lines
    .filter((line) => line.includes(":"))
    .map((line) => {
      const colon = line.indexOf(":");
      return [
        line.slice(0, colon).trim().toLowerCase(),
        line.slice(colon + 1).trim()
      ];
    });
  return Object.fromEntries(pairs);
}

/** The key of a valid upgrade request, or undefined. Any other request gets no upgrade. */
function upgradeKeyOf(head) {
  const lines = head.split("\r\n");
  const headers = headersOf(lines.slice(1));
  const key = headers["sec-websocket-key"];
  const valid =
    REQUEST_LINE.test(lines[0]) &&
    headers.upgrade?.toLowerCase() === "websocket" &&
    headers["sec-websocket-version"] === "13" &&
    KEY_PATTERN.test(key ?? "");
  if (!valid) return undefined;
  return key;
}

function acceptResponse(key) {
  const accept = createHash("sha1").update(`${key}${GUID}`).digest("base64");
  return `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`;
}

/** Each check is a way a client frame is not one. The first that fails closes the connection. */
const FRAME_CHECKS = [
  { fails: (first) => (first & 0x70) !== 0 },
  { fails: (first) => (first & 0x80) === 0 },
  { fails: (_first, second) => (second & 0x80) === 0 }
];

const EXTENDED_LENGTH = {
  126: { extra: 2, length: (buffer) => buffer.readUInt16BE(2) },
  127: {
    extra: 8,
    length: (buffer) =>
      buffer.readUInt32BE(2) * 2 ** 32 + buffer.readUInt32BE(6)
  }
};

/** The longest payload a control frame may carry; a data frame has no such limit. */
function controlLimitOf(control) {
  if (control) return SHORT_MAX;
  return Infinity;
}

function unmask(masked, mask) {
  const plain = Buffer.alloc(masked.length);
  for (let index = 0; index < masked.length; index += 1) {
    plain[index] = masked[index] ^ mask[index % 4];
  }
  return plain;
}

/**
 * The facts of a client frame's head. A short head is padded so that every length read stays inside the buffer; the
 * rules below test the buffer's size before they use any of these values.
 */
function frameFactsOf(buffer) {
  const padded = Buffer.concat([buffer, Buffer.alloc(10)]);
  const [first, second] = buffer;
  const code = (second ?? 0) & 0x7f;
  const plan = Object.assign(
    { extra: 0, length: () => code },
    EXTENDED_LENGTH[code]
  );
  const headerSize = 2 + plan.extra + 4;
  const length = plan.length(padded);
  return {
    buffer,
    first,
    headerSize,
    length,
    control: (first & 0x0f) >= 8,
    faults: FRAME_CHECKS.some((check) => check.fails(first, second)),
    size: headerSize + length
  };
}

/** The frame a complete client head describes, with its unmasked payload. */
function frameOf(facts) {
  const mask = facts.buffer.subarray(facts.headerSize - 4, facts.headerSize);
  const payload = unmask(
    facts.buffer.subarray(facts.headerSize, facts.size),
    mask
  );
  return {
    status: "frame",
    size: facts.size,
    frame: { opcode: facts.first & 0x0f, payload }
  };
}

/** Reads one client frame from the head of the buffer: a frame with its size, a fault, or a wait for more bytes. */
function decodeClientFrame(buffer) {
  const facts = frameFactsOf(buffer);
  if (facts.buffer.length < 2) return WAIT;
  if (facts.faults) return FAULT;
  if (facts.buffer.length < facts.headerSize) return WAIT;
  if (facts.length > MAX_FRAME_BYTES) return FAULT;
  if (facts.length > controlLimitOf(facts.control)) return FAULT;
  if (facts.buffer.length < facts.size) return WAIT;
  return frameOf(facts);
}

/** The length field of a server frame, by the size of its payload. */
const LENGTH_FIELDS = [
  { max: SHORT_MAX, header: (first, length) => Buffer.from([first, length]) },
  {
    max: 0xffff,
    header: (first, length) => {
      const header = Buffer.alloc(4);
      header[0] = first;
      header[1] = 126;
      header.writeUInt16BE(length, 2);
      return header;
    }
  },
  {
    max: Number.MAX_SAFE_INTEGER,
    header: (first, length) => {
      const header = Buffer.alloc(10);
      header[0] = first;
      header[1] = 127;
      header.writeUInt32BE(Math.floor(length / 2 ** 32), 2);
      header.writeUInt32BE(length % 2 ** 32, 6);
      return header;
    }
  }
];

/** One server frame. A server never masks, so the mask bit stays clear. */
export function serverFrame(opcode, payload) {
  const field = LENGTH_FIELDS.find(
    (candidate) => payload.length <= candidate.max
  );
  return Buffer.concat([field.header(0x80 | opcode, payload.length), payload]);
}

/** One text frame that carries a JSON-RPC message. */
export function messageFrame(message) {
  return serverFrame(OPCODE.text, Buffer.from(JSON.stringify(message), "utf8"));
}

function closeWith(state, code) {
  state.closed = true;
  state.socket.end(
    serverFrame(OPCODE.close, Buffer.from([code >> 8, code & 0xff]))
  );
}

function fail(state) {
  closeWith(state, CLOSE_PROTOCOL);
}

function parseJson(payload) {
  try {
    return JSON.parse(payload.toString("utf8"));
  } catch {
    return undefined;
  }
}

function receiveText(state, payload) {
  const message = parseJson(payload);
  if (message === undefined) return fail(state);
  return state.handlers.onMessage(message);
}

/**
 * What the server does with each kind of client frame. Every opcode without an action is a protocol fault, so the
 * table holds an entry for each of the sixteen opcodes.
 */
const CLIENT_FRAME_ACTIONS = {
  ...Object.fromEntries(
    Array.from({ length: 16 }, (_, opcode) => [opcode, (state) => fail(state)])
  ),
  [OPCODE.text]: (state, frame) => receiveText(state, frame.payload),
  [OPCODE.ping]: (state, frame) => {
    state.socket.write(serverFrame(OPCODE.pong, frame.payload));
  },
  [OPCODE.pong]: () => undefined,
  [OPCODE.close]: (state) => closeWith(state, CLOSE_NORMAL)
};

function dispatchFrame(state, frame) {
  CLIENT_FRAME_ACTIONS[frame.opcode](state, frame);
}

/** Each complete client frame is handled in order, until the buffer runs out, the connection fails, or it closes. */
function drainFrames(state) {
  const next = decodeClientFrame(state.frames);
  if (next.status === "wait") return undefined;
  if (next.status === "fault") return fail(state);
  state.frames = state.frames.subarray(next.size);
  dispatchFrame(state, next.frame);
  if (state.closed) return undefined;
  return drainFrames(state);
}

function frameInput(state, chunk) {
  state.frames = Buffer.concat([state.frames, chunk]);
  return drainFrames(state);
}

function refuse(state) {
  state.closed = true;
  state.socket.end(REFUSAL);
}

function upgrade(state, key, rest) {
  state.upgraded = true;
  state.socket.write(acceptResponse(key));
  state.handlers.onOpen();
  frameInput(state, rest);
}

/**
 * Reads the handshake head. A first line that is not a request line refuses the socket at once. While the head is
 * open, it waits, unless it has outgrown the limit. A closed head without a valid key gets no upgrade.
 */
function headInput(state, chunk) {
  state.head = Buffer.concat([state.head, chunk]);
  const text = state.head.toString("latin1");
  const firstLine = text.split("\n")[0].replace(/\r$/, "");
  const end = state.head.indexOf(HEAD_END);
  const key = upgradeKeyOf(
    state.head.subarray(0, Math.max(end, 0)).toString("latin1")
  );
  const badLine = text.includes("\n") && !REQUEST_LINE.test(firstLine);
  const open = end === -1;
  if (badLine) return refuse(state);
  if (open && state.head.length > MAX_HEAD_BYTES) return refuse(state);
  if (open) return undefined;
  if (key === undefined) return refuse(state);
  return upgrade(state, key, state.head.subarray(end + HEAD_END.length));
}

function receive(state, chunk) {
  if (state.closed) return undefined;
  if (state.upgraded) return frameInput(state, chunk);
  return headInput(state, chunk);
}

/**
 * Takes a socket for the WebSocket: the handshake first, then frames. The handlers get onOpen once the 101 is sent, and
 * onMessage with each parsed text frame. A socket that does not upgrade, or that sends anything but frames, is closed.
 */
export function upgradeSocket(socket, handlers) {
  const state = {
    socket,
    handlers,
    head: Buffer.alloc(0),
    frames: Buffer.alloc(0),
    upgraded: false,
    closed: false
  };
  socket.on("data", (chunk) => receive(state, chunk));
}
