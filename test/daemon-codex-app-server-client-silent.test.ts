import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { createAppServerClient } from "../src/daemon/codex-app-server-client.js";
import { waitUntil } from "./wait-until.js";

function serverRequestLine(id: number): string {
  return `${JSON.stringify({ id, method: "item/tool/requestUserInput", params: {} })}\n`;
}

function sentBy(output: PassThrough): string[] {
  const written: string[] = [];
  output.on("data", (chunk: Buffer) => written.push(chunk.toString()));
  return written;
}

/** The ids of the lines the client wrote, in order. */
function repliedIds(written: string[]): unknown[] {
  return written
    .join("")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => (JSON.parse(line) as { id: unknown }).id);
}

test("a server request the handler leaves unanswered gets no line back", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const written = sentBy(output);
  // Request 5 has no answer; request 6 does.
  const answers = new Map<string | number, { result: unknown }>([
    [6, { result: { decision: "accept" } }]
  ]);
  const client = createAppServerClient({
    input,
    output,
    onNotification: () => undefined,
    onServerRequest: async (request) => answers.get(request.id)
  });
  input.write(serverRequestLine(5));
  input.write(serverRequestLine(6));
  // Request 6 is answered after request 5 was handled in arrival order: its reply proves that 5 got none.
  await waitUntil(() => written.join("").includes('"id":6'));
  assert.deepEqual(repliedIds(written), [6]);
  client.close();
  input.end();
  output.end();
});

test("a server request the handler answers gets its reply under the same id", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const written = sentBy(output);
  const client = createAppServerClient({
    input,
    output,
    onNotification: () => undefined,
    onServerRequest: async () => ({ result: { decision: "accept" } })
  });
  input.write(serverRequestLine(6));
  await waitUntil(() => written.join("").includes("\n"));
  assert.deepEqual(JSON.parse(written.join("").trim()), {
    id: 6,
    result: { decision: "accept" }
  });
  client.close();
  input.end();
  output.end();
});
