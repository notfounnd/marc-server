// A stand-in for `codex app-server --listen stdio://` in the codex app-server driver tests. It speaks
// JSONL on stdin and stdout, and it runs the steps of the scenario named by FAKE_SCENARIO. The scenario
// table, in supervision-fake-scenarios.mjs, declares every scenario, so the script decides nothing for the
// tests. It appends every message it receives to FAKE_LOG_FILE, so the tests assert what the driver sent.
//
// Environment (test-only, never a token):
//   FAKE_SCENARIO    one key of SCENARIOS (default: success)
//   FAKE_THREAD_ID   the thread id handed out on thread/start (default: f5-thread-1)
//   FAKE_TURN_ID     the turn id handed out on turn/start (default: f5-turn-1)
//   FAKE_LOG_FILE    where received messages are appended, as JSONL (default: the null device)
// The argument `--version` answers the version probe the way the real executable does, and exits.
import fs from "node:fs";
import os from "node:os";
import readline from "node:readline";
import { THREAD_ID } from "./supervision-fake-messages.mjs";
import {
  CONFIG_READ,
  MCP_LIST,
  MCP_STATE,
  TRUST_MODE,
  startupAtOpenOf,
  withServers
} from "./supervision-fake-config.mjs";
import { SCENARIOS } from "./supervision-fake-scenarios.mjs";

if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.167.2\n");
  process.exit(0);
}

const LOG_FILE = process.env.FAKE_LOG_FILE ?? os.devnull;
const SCENARIO = SCENARIOS[process.env.FAKE_SCENARIO ?? "success"];
const resumeMode = SCENARIO.resume ?? "ok";
const state = { threadId: THREAD_ID };
const steps = [...SCENARIO.steps];
let waiting = null;
let last = null;

const RESUME_REPLIES = {
  ok: (params) => {
    state.threadId = params.threadId;
    return { result: { thread: { id: params.threadId } } };
  },
  active_writer: (params) => ({
    error: {
      code: -32600,
      message: `thread ${params.threadId} already has an active writer`
    }
  })
};

// A method the fixture answers with JSON-RPC "method not found", as an older App Server does.
const MISSING_METHOD = process.env.FAKE_MISSING_METHOD ?? "";
const STARTUP_AT_OPEN = startupAtOpenOf(send);
const opened = (reply) => (message) => {
  STARTUP_AT_OPEN[MCP_STATE]();
  return reply(message);
};
const HANDSHAKE = {
  initialize: () => ({ result: { userAgent: "marc-fake-codex-appserver" } }),
  "config/read": (message) =>
    withServers(CONFIG_READ[TRUST_MODE](message.params)),
  "mcpServerStatus/list": () => MCP_LIST[MCP_STATE](),
  "thread/start": opened(() => {
    state.threadId = THREAD_ID;
    return { result: { thread: { id: THREAD_ID } } };
  }),
  "thread/resume": opened((message) =>
    RESUME_REPLIES[resumeMode](message.params)
  )
};
const MATCHES = {
  await_method: (step, message) => message.method === step.method,
  await_response: (step, message) =>
    message.method === undefined && message.id === step.id,
  // A pause matches no message: the timer resumes the steps.
  sleep: () => false
};
const RUNNERS = {
  await_method: (step) => {
    waiting = step;
  },
  await_response: (step) => {
    waiting = step;
  },
  sleep: (step) => {
    waiting = step;
    setTimeout(() => {
      waiting = null;
      advance();
    }, step.ms);
  },
  reply: (step) => send({ id: last.id, ...step.body }),
  notify: (step) =>
    send({
      method: step.method,
      params: { threadId: state.threadId, ...step.params }
    }),
  request: (step) =>
    send({
      id: step.id,
      method: step.method,
      params: { threadId: state.threadId, ...step.params }
    }),
  exit: (step) => process.stdout.end(() => process.exit(step.code))
};
function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}
function advance() {
  while (waiting === null && steps.length > 0) {
    const step = steps.shift();
    RUNNERS[step.kind](step);
  }
}

/** A request with an id and a handler is answered. A notification, or a method without a handler, gets no answer. */
function answerHandshake(message) {
  if (message.id === undefined) return undefined;
  const handler = HANDSHAKE[message.method];
  if (handler === undefined) return undefined;
  return send({ id: message.id, ...handler(message) });
}

/** The one method the fixture is told to miss gets a "method not found" error. A notification gets no answer. */
function answerMissing(message) {
  if (message.id === undefined) return false;
  if (message.method !== MISSING_METHOD) return false;
  send({
    id: message.id,
    error: { code: -32601, message: `Method not found: ${message.method}` }
  });
  return true;
}

/** A waiting step resumes on the message it matches. A pause matches none, and nothing waits when no step does. */
function resumeOn(message) {
  if (waiting === null) return undefined;
  if (!MATCHES[waiting.kind](waiting, message)) return undefined;
  last = message;
  waiting = null;
  advance();
  return undefined;
}

function onMessage(message) {
  fs.appendFileSync(LOG_FILE, `${JSON.stringify(message)}\n`);
  if (answerMissing(message)) return undefined;
  answerHandshake(message);
  return resumeOn(message);
}

readline
  .createInterface({ input: process.stdin })
  .on("line", (line) => onMessage(JSON.parse(line)));
process.stdin.on("end", () => process.exit(0));
advance();
