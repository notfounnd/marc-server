import assert from "node:assert/strict";
import { once } from "node:events";
import net from "node:net";
import { test } from "node:test";
import { hostPort, sharedThread } from "./daemon-codex-host-shared-fixtures.js";
import { upgradeClient } from "./daemon-codex-host-tui-client.js";

/** A JSON-RPC line as the stdio transport writes it. The host's socket is WebSocket, so it must refuse this. */
const JSON_LINE = '{"id":1,"method":"initialize","params":{}}\n';

test(
  "the fixture refuses a JSON line sent without the handshake",
  { timeout: 30000 },
  async (t) => {
    const shared = await sharedThread(t, 1000);
    const socket = net.connect(
      await hostPort(shared.thread.daemon.dataDir),
      "127.0.0.1"
    );
    socket.on("error", () => undefined);
    await once(socket, "connect");
    let received = "";
    socket.on("data", (chunk: Buffer) => {
      received += chunk.toString("latin1");
    });
    socket.write(JSON_LINE);
    await once(socket, "close");
    assert.match(received, /^HTTP\/1\.1 400 /);
    assert.doesNotMatch(received, /101 Switching/);
  }
);

test(
  "the fixture closes with 1002 a JSON line sent after the handshake",
  { timeout: 30000 },
  async (t) => {
    const shared = await sharedThread(t, 1000);
    const socket = net.connect(
      await hostPort(shared.thread.daemon.dataDir),
      "127.0.0.1"
    );
    socket.on("error", () => undefined);
    await once(socket, "connect");
    const closes: Buffer[] = [];
    await upgradeClient(socket, {
      onMessage: () => undefined,
      onClose: (payload) => {
        closes.push(payload);
      }
    });
    socket.write(JSON_LINE);
    await once(socket, "close");
    assert.deepEqual(closes, [Buffer.from([0x03, 0xea])]);
  }
);
