import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import {
  createAppServerClient,
  RpcError,
  TransportClosedError,
  type ServerRequestReply
} from "../src/daemon/codex-app-server-client.js";
import { waitUntil } from "./wait-until.js";

interface Harness {
  input: PassThrough;
  client: ReturnType<typeof createAppServerClient>;
  notifications: { method: string; params: unknown }[];
  sent: () => Record<string, unknown>[];
}

/** The server side is `input`; what this client writes is read back from `output`. */
function harness(
  onServerRequest: () => Promise<ServerRequestReply> = async () => ({
    result: null
  })
): Harness {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString("utf8");
  });
  const notifications: { method: string; params: unknown }[] = [];
  const client = createAppServerClient({
    input,
    output,
    onNotification: (method, params) => {
      notifications.push({ method, params });
    },
    onServerRequest
  });
  const sent = () =>
    written
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { input, client, notifications, sent };
}

const line = (message: unknown) => `${JSON.stringify(message)}\n`;

test("responses are matched by id, so out-of-order answers reach the right request", async () => {
  const h = harness();
  const first = h.client.request("first", {});
  const second = h.client.request("second", {});
  h.input.write(line({ id: 2, result: "second answer" }));
  h.input.write(line({ id: 1, result: "first answer" }));
  assert.equal(await first, "first answer");
  assert.equal(await second, "second answer");
  await waitUntil(() => h.sent().length === 2);
  assert.deepEqual(
    h.sent().map((message) => message.id),
    [1, 2]
  );
});

test("an error response rejects its request with the code and message", async () => {
  const h = harness();
  const pending = h.client.request("turn/start", {});
  const rejected = assert.rejects(
    pending,
    (error) =>
      error instanceof RpcError &&
      error.code === -32600 &&
      error.message === "thread already has an active writer"
  );
  h.input.write(
    line({
      id: 1,
      error: { code: -32600, message: "thread already has an active writer" }
    })
  );
  await rejected;
});

test("a notification is passed to the handler with its method and params", async () => {
  const h = harness();
  h.input.write(
    line({
      method: "turn/completed",
      params: { turn: { status: "completed" } }
    })
  );
  await waitUntil(() => h.notifications.length === 1);
  assert.deepEqual(h.notifications, [
    { method: "turn/completed", params: { turn: { status: "completed" } } }
  ]);
});

test("notify writes a message with no id", async () => {
  const h = harness();
  h.client.notify("initialized", {});
  await waitUntil(() => h.sent().length === 1);
  assert.deepEqual(h.sent(), [{ method: "initialized", params: {} }]);
});

const SERVER_REQUEST_ROWS: readonly {
  name: string;
  reply: ServerRequestReply;
  expected: Record<string, unknown>;
}[] = [
  {
    name: "a result is written back under the same string id",
    reply: { result: { decision: "accept" } },
    expected: { id: "perm-1", result: { decision: "accept" } }
  },
  {
    name: "an error is written back under the same string id",
    reply: { error: { code: -32601, message: "not handled" } },
    expected: { id: "perm-1", error: { code: -32601, message: "not handled" } }
  }
];

for (const row of SERVER_REQUEST_ROWS) {
  test(`a server request is answered: ${row.name}`, async () => {
    const h = harness(async () => row.reply);
    h.input.write(
      line({
        id: "perm-1",
        method: "item/permissions/requestApproval",
        params: {}
      })
    );
    await waitUntil(() => h.sent().length === 1);
    assert.deepEqual(h.sent(), [row.expected]);
  });
}

test("the stream ending rejects every request still waiting, and reports eof", async () => {
  const h = harness();
  const pending = h.client.request("thread/start", {});
  const rejected = assert.rejects(
    pending,
    (error) => error instanceof TransportClosedError && error.end.kind === "eof"
  );
  h.input.end();
  await rejected;
  assert.deepEqual(await h.client.closed, { kind: "eof" });
});

test("a line that is not JSON closes the transport as a protocol error", async () => {
  const h = harness();
  const pending = h.client.request("thread/start", {});
  const rejected = assert.rejects(
    pending,
    (error) =>
      error instanceof TransportClosedError &&
      error.end.kind === "protocol_error"
  );
  h.input.write("this is not JSON\n");
  await rejected;
  assert.deepEqual(await h.client.closed, {
    kind: "protocol_error",
    detail: "unreadable message"
  });
});

test("a request made after the stream ended is rejected at once", async () => {
  const h = harness();
  h.input.end();
  await h.client.closed;
  await assert.rejects(
    h.client.request("thread/start", {}),
    TransportClosedError
  );
});
