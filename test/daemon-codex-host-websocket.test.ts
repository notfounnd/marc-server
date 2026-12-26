import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import { test } from "node:test";
import {
  handshakeFault,
  openHostClient
} from "../src/daemon/codex-host-websocket.js";
import { OPCODE } from "../src/daemon/codex-websocket-frame.js";
import { waitUntil } from "./wait-until.js";
import {
  ACCEPT,
  EXPECTED_HEAD,
  KEY,
  MASK,
  OK_STATUS,
  RESULTS,
  fakeServer,
  fixedRandom,
  pipes
} from "./daemon-codex-host-websocket-server.js";

function handlers(notes: { method: string; params: unknown }[] = []) {
  return {
    onNotification: (method: string, params: unknown) => {
      notes.push({ method, params });
    },
    onServerRequest: async () => undefined
  };
}

test(
  "the handshake with the right Accept opens the link, and initialize and config/read complete",
  { timeout: 3000 },
  async () => {
    const { client, server } = pipes();
    const fake = fakeServer(server, OK_STATUS, ACCEPT);
    const rpc = await openHostClient(client, handlers(), {
      timeoutMs: 1000,
      random: fixedRandom
    });
    assert.ok(rpc);
    assert.deepEqual(
      await rpc.request("initialize", {
        clientInfo: { name: "marc-host-probe", version: "0" },
        capabilities: { experimentalApi: true }
      }),
      RESULTS.initialize
    );
    assert.deepEqual(
      await rpc.request("config/read", { includeLayers: true }),
      RESULTS["config/read"]
    );
    // Both answers arrived, and the fake records each request before it answers it.
    assert.equal(fake.head, EXPECTED_HEAD);
    assert.deepEqual(
      fake.frames.map((frame) => JSON.parse(frame.payload.toString()).method),
      ["initialize", "config/read"]
    );
    assert.deepEqual(
      fake.frames.map((frame) => frame.mask),
      [MASK, MASK]
    );
    assert.ok(fake.frames[0].payload.length > 125);
    rpc.close();
  }
);

test("the handshake helper accepts a 101 with the Accept of its key", () => {
  assert.equal(
    handshakeFault(`${OK_STATUS}\r\nSec-WebSocket-Accept: ${ACCEPT}`, KEY),
    undefined
  );
});

/** Each row is a response the client must refuse: the link is not returned, and the caller stops the proxy. */
const REFUSED: { name: string; status: string; accept: string }[] = [
  {
    name: "a wrong Accept",
    status: OK_STATUS,
    accept: "AAAAAAAAAAAAAAAAAAAAAAAAAAA="
  },
  {
    name: "a 200 status instead of 101",
    status: "HTTP/1.1 200 OK",
    accept: ACCEPT
  }
];

for (const row of REFUSED) {
  test(`the handshake refuses ${row.name}`, { timeout: 3000 }, async () => {
    const { client, server } = pipes();
    fakeServer(server, row.status, row.accept);
    assert.equal(
      await openHostClient(client, handlers(), {
        timeoutMs: 1000,
        random: fixedRandom
      }),
      undefined
    );
  });
}

test(
  "a server that never answers the handshake is refused at the timeout",
  { timeout: 3000 },
  async () => {
    const { client } = pipes();
    assert.equal(
      await openHostClient(client, handlers(), {
        timeoutMs: 20,
        random: fixedRandom
      }),
      undefined
    );
  }
);

test(
  "a ping gets a masked pong with the same payload",
  { timeout: 3000 },
  async () => {
    const { client, server } = pipes();
    const fake = fakeServer(server, OK_STATUS, ACCEPT);
    const rpc = await openHostClient(client, handlers(), {
      timeoutMs: 1000,
      random: fixedRandom
    });
    assert.ok(rpc);
    fake.send(Buffer.from([0x89, 0x02, 0x70, 0x69]));
    await waitUntil(() =>
      fake.frames.some((frame) => frame.opcode === OPCODE.pong)
    );
    const pongs = fake.frames.filter((frame) => frame.opcode === OPCODE.pong);
    assert.deepEqual(
      pongs.map((frame) => frame.payload.toString()),
      ["pi"]
    );
    assert.deepEqual(
      pongs.map((frame) => frame.mask),
      [MASK]
    );
    rpc.close();
  }
);

test(
  "a server close gets a close back and ends the link as eof",
  { timeout: 3000 },
  async () => {
    const { client, server } = pipes();
    const fake = fakeServer(server, OK_STATUS, ACCEPT);
    const rpc = await openHostClient(client, handlers(), {
      timeoutMs: 1000,
      random: fixedRandom
    });
    assert.ok(rpc);
    fake.send(Buffer.from([0x88, 0x02, 0x03, 0xe8]));
    assert.deepEqual(await rpc.closed, { kind: "eof" });
    await waitUntil(() =>
      fake.frames.some((frame) => frame.opcode === OPCODE.close)
    );
    assert.deepEqual(
      fake.frames
        .filter((frame) => frame.opcode === OPCODE.close)
        .map((frame) => frame.payload),
      [Buffer.from([0x03, 0xe8])]
    );
  }
);

test(
  "a binary frame from the server ends the link as a protocol error",
  { timeout: 3000 },
  async () => {
    const { client, server } = pipes();
    const fake = fakeServer(server, OK_STATUS, ACCEPT);
    const rpc = await openHostClient(client, handlers(), {
      timeoutMs: 1000,
      random: fixedRandom
    });
    assert.ok(rpc);
    fake.send(Buffer.from([0x82, 0x01, 0x00]));
    assert.equal((await rpc.closed).kind, "protocol_error");
  }
);

test(
  "a 64 KiB notification reaches the JSON-RPC client as one message",
  { timeout: 3000 },
  async () => {
    const { client, server } = pipes();
    const fake = fakeServer(server, OK_STATUS, ACCEPT);
    const notes: { method: string; params: unknown }[] = [];
    const rpc = await openHostClient(client, handlers(notes), {
      timeoutMs: 1000,
      random: fixedRandom
    });
    assert.ok(rpc);
    const body = Buffer.from(
      JSON.stringify({ method: "note", params: "a".repeat(70_000) })
    );
    assert.ok(body.length > 65_535);
    const header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 0x7f;
    header.writeBigUInt64BE(BigInt(body.length), 2);
    fake.send(Buffer.concat([header, body]));
    await waitUntil(() => notes.length === 1);
    assert.deepEqual(notes, [{ method: "note", params: "a".repeat(70_000) }]);
    rpc.close();
  }
);

test(
  "a write error during the handshake rejects at once, with its reason",
  { timeout: 3000 },
  async () => {
    const input = new PassThrough();
    const output = new Writable({
      write: (_chunk, _encoding, done) => done(new Error("broken pipe"))
    });
    await assert.rejects(
      openHostClient({ input, output }, handlers(), {
        timeoutMs: 500,
        random: fixedRandom
      }),
      /the handshake write failed: broken pipe/
    );
  }
);

const NOTE_BODY = Buffer.from(
  JSON.stringify({ method: "note", params: "late" })
);
const NOTE_FRAME = Buffer.concat([
  Buffer.from([0x81, NOTE_BODY.length]),
  NOTE_BODY
]);
const HEAD_101 = Buffer.from(
  `${OK_STATUS}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${ACCEPT}\r\n\r\n`
);

/** Each row is the server's bytes in the order they are written: the 101 may come with the first bytes of a frame. */
const WITH_THE_101: { name: string; chunks: Buffer[] }[] = [
  {
    name: "the first bytes of a frame in the same chunk",
    chunks: [
      Buffer.concat([HEAD_101, NOTE_FRAME.subarray(0, 3)]),
      NOTE_FRAME.subarray(3)
    ]
  },
  {
    name: "one whole frame in the same chunk",
    chunks: [Buffer.concat([HEAD_101, NOTE_FRAME])]
  }
];

for (const row of WITH_THE_101) {
  test(
    `a 101 that arrives with ${row.name} delivers the frame`,
    { timeout: 3000 },
    async () => {
      const { client, server } = pipes();
      const notes: { method: string; params: unknown }[] = [];
      const opening = openHostClient(client, handlers(notes), {
        timeoutMs: 1000,
        random: fixedRandom
      });
      const [first, ...rest] = row.chunks;
      server.output.write(first as Buffer);
      const rpc = await opening;
      for (const chunk of rest) server.output.write(chunk);
      await waitUntil(() => notes.length === 1, { timeoutMs: 2_000 });
      assert.ok(rpc);
      assert.deepEqual(notes, [{ method: "note", params: "late" }]);
      rpc.close();
    }
  );
}
