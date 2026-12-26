import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Socket } from "node:net";
import {
  handshakeFault,
  handshakeRequest
} from "../src/daemon/codex-host-websocket.js";
import {
  encodeClientFrame,
  FrameReader,
  OPCODE,
  type WsEvent
} from "../src/daemon/codex-websocket-frame.js";

/** The fake TUI's side of the WebSocket: what it sends, as a masked text frame. */
export type WsClient = {
  send: (message: Record<string, unknown>) => void;
  close: () => void;
};

export type WsClientHandlers = {
  onMessage: (message: unknown) => void;
  onClose: (payload: Buffer) => void;
};

const HEAD_END = Buffer.from("\r\n\r\n");

/** The response head, and the bytes that followed it in the same chunk. An empty head when the socket closes first. */
function readHead(socket: Socket): Promise<{ head: string; rest: Buffer }> {
  return new Promise((resolve) => {
    let received = Buffer.alloc(0);
    const finish = (head: string, rest: Buffer): void => {
      socket.off("data", onData);
      socket.off("close", onClose);
      resolve({ head, rest });
    };
    const onData = (chunk: Buffer): void => {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf(HEAD_END);
      if (end === -1) return;
      finish(
        received.subarray(0, end).toString("latin1"),
        received.subarray(end + HEAD_END.length)
      );
    };
    const onClose = (): void => finish("", Buffer.alloc(0));
    socket.on("data", onData);
    socket.on("close", onClose);
  });
}

/**
 * Upgrades a connected socket as a TUI does: the handshake, checked with the production check, then masked frames out
 * and server frames in. Each text frame is handed over parsed.
 */
export async function upgradeClient(
  socket: Socket,
  handlers: WsClientHandlers
): Promise<WsClient> {
  const key = randomBytes(16).toString("base64");
  socket.write(handshakeRequest(key));
  const { head, rest } = await readHead(socket);
  assert.equal(handshakeFault(head, key), undefined);
  const write = (opcode: number, payload: Buffer): void => {
    socket.write(encodeClientFrame(opcode, payload, randomBytes(4)));
  };
  const EVENT_ACTIONS: {
    [K in WsEvent["kind"]]: (event: Extract<WsEvent, { kind: K }>) => void;
  } = {
    text: (event) => handlers.onMessage(JSON.parse(event.text)),
    ping: (event) => write(OPCODE.pong, event.payload),
    pong: () => undefined,
    close: (event) => {
      handlers.onClose(event.payload);
      socket.end();
    },
    fault: () => socket.destroy()
  };
  const reader = new FrameReader();
  const deliver = (events: WsEvent[]): void => {
    for (const event of events) {
      (EVENT_ACTIONS[event.kind] as (value: WsEvent) => void)(event);
    }
  };
  socket.on("data", (chunk: Buffer) => deliver(reader.push(chunk)));
  deliver(reader.push(rest));
  return {
    send: (message) => {
      write(OPCODE.text, Buffer.from(JSON.stringify(message), "utf8"));
    },
    close: () => {
      socket.destroy();
    }
  };
}
