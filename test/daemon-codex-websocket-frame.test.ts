import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeClientFrame,
  FrameReader,
  OPCODE,
  type WsEvent
} from "../src/daemon/codex-websocket-frame.js";

const MASK = Buffer.from([0x01, 0x02, 0x03, 0x04]);

/** Unmasks a client payload with the four mask bytes that the frame carries before it. */
function unmask(masked: Buffer, mask: Buffer): Buffer {
  const plain = Buffer.alloc(masked.length);
  for (let index = 0; index < masked.length; index += 1) {
    plain[index] = masked[index] ^ mask[index % 4];
  }
  return plain;
}

/** The header bytes of a masked client text frame, by payload size: the mask bit is set in each. */
const CLIENT_HEADERS = [
  { name: "a 2-byte payload uses the 7-bit length", size: 2, header: "8182" },
  { name: "a 126-byte payload uses 16 bits", size: 126, header: "81fe007e" },
  {
    name: "a 65536-byte payload uses 64 bits",
    size: 65536,
    header: "81ff0000000000010000"
  }
];

for (const row of CLIENT_HEADERS) {
  test(`client frame: ${row.name}`, () => {
    const payload = Buffer.alloc(row.size, 0x61);
    const frame = encodeClientFrame(OPCODE.text, payload, MASK);
    const headerLength = row.header.length / 2;
    assert.equal(
      frame.subarray(0, headerLength + 4).toString("hex"),
      `${row.header}01020304`
    );
    assert.equal(frame.length, headerLength + 4 + row.size);
    assert.deepEqual(unmask(frame.subarray(headerLength + 4), MASK), payload);
  });
}

/** Server text frames are not masked, so the header carries the length and no mask bit. */
const SERVER_HEADERS = [
  { name: "a short text frame", size: 2, header: "8102" },
  { name: "a 126-byte text frame", size: 126, header: "817e007e" },
  {
    name: "a 65536-byte text frame",
    size: 65536,
    header: "817f0000000000010000"
  }
];

for (const row of SERVER_HEADERS) {
  test(`server frame: ${row.name} is one text event`, () => {
    const text = "x".repeat(row.size);
    const frame = Buffer.concat([
      Buffer.from(row.header, "hex"),
      Buffer.from(text)
    ]);
    assert.deepEqual(new FrameReader().push(frame), [{ kind: "text", text }]);
  });
}

test("a frame split into single bytes is read once it is complete", () => {
  const text = "y".repeat(126);
  const frame = Buffer.concat([
    Buffer.from("817e007e", "hex"),
    Buffer.from(text)
  ]);
  const reader = new FrameReader();
  const events: WsEvent[] = [];
  for (const byte of frame) {
    events.push(...reader.push(Buffer.from([byte])));
  }
  assert.deepEqual(events, [{ kind: "text", text }]);
});

test("a fragmented text message becomes one text event", () => {
  const reader = new FrameReader();
  assert.deepEqual(reader.push(Buffer.from([0x01, 0x02, 0x61, 0x62])), []);
  assert.deepEqual(reader.push(Buffer.from([0x80, 0x02, 0x63, 0x64])), [
    { kind: "text", text: "abcd" }
  ]);
});

/** Control frames: a ping is answered by the client, a pong is ignored, and a close is answered. */
const CONTROL_FRAMES: { name: string; bytes: number[]; event: WsEvent }[] = [
  {
    name: "a ping",
    bytes: [0x89, 0x02, 0x70, 0x69],
    event: { kind: "ping", payload: Buffer.from("pi") }
  },
  { name: "a pong", bytes: [0x8a, 0x00], event: { kind: "pong" } },
  {
    name: "a close with its status code",
    bytes: [0x88, 0x02, 0x03, 0xe8],
    event: { kind: "close", payload: Buffer.from([0x03, 0xe8]) }
  }
];

for (const row of CONTROL_FRAMES) {
  test(`control frame: ${row.name}`, () => {
    assert.deepEqual(new FrameReader().push(Buffer.from(row.bytes)), [
      row.event
    ]);
  });
}

/** Each row is a frame the client must refuse. The reader reports one fault and stops reading. */
const FAULTS: { name: string; bytes: number[] }[] = [
  { name: "a binary frame", bytes: [0x82, 0x01, 0x00] },
  { name: "an unknown opcode", bytes: [0x83, 0x00] },
  {
    name: "a masked server frame",
    bytes: [0x81, 0x81, 0x00, 0x00, 0x00, 0x00, 0x61]
  },
  { name: "a reserved bit set", bytes: [0xc1, 0x00] },
  { name: "a continuation with no message", bytes: [0x80, 0x01, 0x61] },
  { name: "a fragmented ping", bytes: [0x09, 0x00] },
  {
    name: "a control frame longer than 125 bytes",
    bytes: [0x89, 0x7e, 0x00, 0x7e, ...Array<number>(126).fill(0)]
  },
  {
    name: "a length over the message limit",
    bytes: [0x81, 0x7f, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00]
  },
  {
    name: "a text frame inside a fragmented message",
    bytes: [0x01, 0x01, 0x61, 0x01, 0x01, 0x62]
  }
];

for (const row of FAULTS) {
  test(`fault: ${row.name}`, () => {
    const reader = new FrameReader();
    assert.deepEqual(
      reader.push(Buffer.from(row.bytes)).map((event) => event.kind),
      ["fault"]
    );
    assert.deepEqual(reader.push(Buffer.from([0x81, 0x02, 0x68, 0x69])), []);
  });
}
