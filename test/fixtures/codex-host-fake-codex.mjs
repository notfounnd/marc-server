// A stand-in for the Codex CLI in the host tests. Its arguments after the script name pick the mode:
//   app-server --listen unix://<path>   the host: a persistent App Server that answers JSON-RPC over a WebSocket on loopback TCP. It
//                                       writes its port beside the endpoint, starts one grandchild like a real host
//                                       with a shell-spawned tool, and writes the pids to FAKE_HOST_RECORD. Its threads
//                                       persist in FAKE_STATE, as Codex rollouts do, and every received method is logged
//                                       to FAKE_HOST_LOG. A turn whose text contains HOLD stays open until it is
//                                       interrupted; a queued entry starts when the thread is free.
//   app-server proxy --sock <path>      the native proxy: it only forwards bytes between its stdio and the host's port.
// Test-only. It never reads or writes the user's Codex configuration, and it talks to no service.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { messageFrame, upgradeSocket } from "./codex-host-fake-ws.mjs";
import {
  answerApproval,
  sharedHandlersOf
} from "./codex-host-fake-approval.mjs";
const args = process.argv.slice(2);
const MODES = { proxy: runProxy };
// The shared mode puts one human approval to every client and logs the answers. It is off unless
// FAKE_APPROVAL_MODE is "shared", so the host answers as it always did.
const SHARED = process.env.FAKE_APPROVAL_MODE === "shared";

function runProxy() {
  connectWhenReady(`${args[3]}.port`, 0);
}

// The proxy retries until the host has written its port, and gives up after 50 attempts.
function connectWhenReady(portFile, attempt) {
  if (fs.existsSync(portFile)) return connectTo(portFile);
  if (attempt >= 50) return process.exit(1);
  return setTimeout(() => connectWhenReady(portFile, attempt + 1), 100);
}

function connectTo(portFile) {
  const socket = net.connect(
    Number(fs.readFileSync(portFile, "utf8")),
    "127.0.0.1"
  );
  socket.on("error", () => process.exit(1));
  socket.on("close", () => process.exit(0));
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
}

function runHost() {
  // The host is started as `[-c setting] app-server --listen <url>`, so the listen value follows its flag.
  const sockPath = args[args.indexOf("--listen") + 1].replace(/^unix:\/\//, "");
  const portFile = `${sockPath}.port`;
  // The native App Server creates its socket folder itself; the fixture does the same.
  fs.mkdirSync(path.dirname(sockPath), { recursive: true });
  fs.rmSync(portFile, { force: true });
  writeRecord();
  const state = loadState();
  const sockets = new Set();
  const server = net.createServer((socket) => serve(socket, state, sockets));
  server.listen(0, "127.0.0.1", () => {
    fs.writeFileSync(portFile, String(server.address().port));
  });
}

function writeRecord() {
  const grandchild = spawn(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000)"],
    {
      stdio: "ignore"
    }
  );
  const record = { args, host: process.pid, grandchild: grandchild.pid };
  fs.writeFileSync(
    process.env.FAKE_HOST_RECORD ?? os.devnull,
    JSON.stringify(record)
  );
}

function loadState() {
  const file = process.env.FAKE_STATE ?? os.devnull;
  const fresh = {
    nextThread: 1,
    nextTurn: 1,
    nextEntry: 1,
    threads: [],
    held: {},
    queued: {},
    queueHeld: {}
  };
  if (!fs.existsSync(file)) return fresh;
  return { ...fresh, ...JSON.parse(fs.readFileSync(file, "utf8")) };
}

function saveState(state) {
  const file = process.env.FAKE_STATE ?? os.devnull;
  fs.writeFileSync(file, JSON.stringify({ ...state, held: undefined }));
}

function serve(socket, state, sockets) {
  socket.on("close", () => sockets.delete(socket));
  socket.on("error", () => sockets.delete(socket));
  // A proxy that goes away resets its connection. The host drops that one connection and keeps serving the others.
  // A socket joins the clients only after its handshake, and a JSON line sent without frames is refused.
  upgradeSocket(socket, {
    onOpen: () => sockets.add(socket),
    onMessage: (message) => receive(message, { state, sockets, socket })
  });
}

/** In the shared mode, a message without a method is the client's answer to an approval request. */
function receive(message, ctx) {
  if (SHARED && message.method === undefined) {
    return answerApproval(message, ctx, { send });
  }
  return answerRequest(message, ctx);
}

function answerRequest(message, ctx) {
  const reply = HANDLERS[message.method]?.(message, ctx) ?? {
    error: { code: -32601, message: `unknown method ${message.method}` }
  };
  logMethod(message);
  if (message.id === undefined) return undefined;
  return send(ctx.socket, { id: message.id, ...reply });
}

function send(socket, payload) {
  socket.write(messageFrame(payload));
}

/** Sends one payload to every connected client, the requester included. */
function sendToAll({ sockets }, payload) {
  for (const socket of sockets) send(socket, payload);
}

function notifyAll({ sockets }, method, params) {
  for (const socket of sockets) send(socket, { method, params });
}

function logMethod(message) {
  appendHostLog({
    method: message.method,
    threadId: message.params?.threadId,
    queuedSubmissionId: message.params?.queuedSubmissionId
  });
}

/** One line of the host log: a method received, or a turn started with the text it carried. */
function appendHostLog(entry) {
  const file = process.env.FAKE_HOST_LOG ?? os.devnull;
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

/** Starts a turn on a thread: it answers at once, and it completes at once unless its text holds it open. */
function startTurn(ctx, threadId, text) {
  const turnId = `fake-turn-${ctx.state.nextTurn}`;
  ctx.state.nextTurn += 1;
  const turn = { id: turnId, status: "inProgress", items: [] };
  appendHostLog({ method: "fake/turnStarted", threadId, turnId, text });
  notifyAll(ctx, "turn/started", { threadId, turn });
  if (text.includes("HOLD")) {
    ctx.state.held[turnId] = threadId;
    return turn;
  }
  notifyAll(ctx, "turn/completed", {
    threadId,
    turn: { ...turn, status: "completed" }
  });
  return turn;
}

/** The next queued entry of a thread starts once no turn of the thread is held open, and the queue has one waiting. */
function startNextQueued(ctx, threadId) {
  const queue = ctx.state.queued[threadId] ?? [];
  const busy = Object.values(ctx.state.held).includes(threadId);
  const held = ctx.state.queueHeld[threadId] === true;
  if (busy || held || queue.length === 0) return undefined;
  const next = queue.shift();
  ctx.state.queued[threadId] = queue;
  startTurn(ctx, threadId, next.text);
  return startNextQueued(ctx, threadId);
}

const TRUST_CONFIG = {
  trusted: (cwd) => ({
    config: { projects: { [cwd]: { trust_level: "trusted" } } }
  }),
  untrusted: (cwd) => ({
    config: { projects: { [cwd]: { trust_level: "untrusted" } } }
  }),
  absent: () => ({ config: { projects: {} } })
};

function enqueueEntry(message, ctx) {
  const threadId = message.params.threadId;
  const text = message.params.input?.[0]?.text ?? "";
  const entryId = `fake-entry-${ctx.state.nextEntry}`;
  ctx.state.nextEntry += 1;
  const queue = ctx.state.queued[threadId] ?? [];
  ctx.state.queued[threadId] = [
    ...queue,
    {
      id: entryId,
      text,
      clientUserMessageId: message.params.clientUserMessageId
    }
  ];
  startNextQueued(ctx, threadId);
  return {
    result: {
      queuedSubmission: {
        id: entryId,
        clientUserMessageId: message.params.clientUserMessageId,
        input: message.params.input
      }
    }
  };
}

/** thread/queue/start: the App Server starts one queued entry, by its id, when the thread is idle and the entry is still queued. */
function startQueued({ threadId, queuedSubmissionId }, ctx) {
  if (!ctx.state.threads.includes(threadId)) {
    return {
      error: { code: -32600, message: "no rollout found for thread id" }
    };
  }
  if (Object.values(ctx.state.held).includes(threadId)) {
    return {
      error: {
        code: -32600,
        message: "thread already has an active or pending turn"
      }
    };
  }
  const queue = ctx.state.queued[threadId] ?? [];
  const entry = queue.find((item) => item.id === queuedSubmissionId);
  if (entry === undefined) {
    return {
      error: {
        code: -32600,
        message: `queued submission not found: ${queuedSubmissionId}`
      }
    };
  }
  ctx.state.queued[threadId] = queue.filter((item) => item !== entry);
  ctx.state.queueHeld[threadId] = false;
  const turn = startTurn(ctx, threadId, entry.text);
  startNextQueued(ctx, threadId);
  return { result: { turn } };
}

/** Test-only: completes a held turn normally, then drains the queue as the App Server does after a turn ends on its own. */
function finishTurn(ctx, turnId) {
  const threadId = ctx.state.held[turnId];
  if (threadId === undefined) return { result: {} };
  delete ctx.state.held[turnId];
  notifyAll(ctx, "turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed", items: [] }
  });
  startNextQueued(ctx, threadId);
  return { result: {} };
}

/** An interrupted turn holds its thread's queue: the App Server starts an entry then only when it is asked to. */
function interruptTurn(ctx, turnId, threadId) {
  delete ctx.state.held[turnId];
  ctx.state.queueHeld[threadId] = true;
  notifyAll(ctx, "turn/completed", {
    threadId,
    turn: { id: turnId, status: "interrupted", items: [] }
  });
  startNextQueued(ctx, threadId);
  return { result: {} };
}

const HANDLERS = {
  initialize: () => ({ result: { userAgent: "fake-codex/0.0.0" } }),
  "config/read": (message) => {
    const mode = process.env.FAKE_TRUST ?? "trusted";
    return { result: TRUST_CONFIG[mode](message.params.cwd) };
  },
  // The readiness list of the mARC server: connected with its tools, for every thread this host serves.
  "mcpServerStatus/list": () => ({
    result: {
      data: [
        {
          name: "mcp-marc",
          runtimeStatus: "connected",
          toolsError: null,
          toolCount: 28
        }
      ]
    }
  }),
  "thread/start": (message, ctx) => {
    const threadId = `fake-thread-${ctx.state.nextThread}`;
    ctx.state.nextThread += 1;
    ctx.state.threads.push(threadId);
    saveState(ctx.state);
    return { result: { thread: { id: threadId } } };
  },
  "thread/resume": (message, ctx) => {
    const known = ctx.state.threads.includes(message.params.threadId);
    if (known) return { result: { thread: { id: message.params.threadId } } };
    return {
      error: { code: -32600, message: "no rollout found for thread id" }
    };
  },
  "turn/start": (message, ctx) => {
    const text = message.params.input?.[0]?.text ?? "";
    const turn = startTurn(ctx, message.params.threadId, text);
    return { result: { turn } };
  },
  "thread/queue/add": (message, ctx) => {
    const threadId = message.params.threadId;
    const known = ctx.state.threads.includes(threadId);
    if (known) return enqueueEntry(message, ctx);
    return {
      error: { code: -32600, message: "no rollout found for thread id" }
    };
  },
  "turn/interrupt": (message, ctx) => {
    const turnId = message.params.turnId;
    const threadId = ctx.state.held[turnId];
    if (threadId === undefined) return { result: {} };
    return interruptTurn(ctx, turnId, threadId);
  },
  "thread/queue/start": (message, ctx) => startQueued(message.params, ctx),
  "fake/finishTurn": (message, ctx) => finishTurn(ctx, message.params.turnId)
};

if (SHARED) Object.assign(HANDLERS, sharedHandlersOf({ sendToAll }));

// The mode runs last: its functions use the tables declared above, which are initialized only once the module has
// evaluated them.
(MODES[args[1]] ?? runHost)();
