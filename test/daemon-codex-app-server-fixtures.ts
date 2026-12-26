import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { AppServerStreams } from "../src/daemon/codex-app-server-client.js";
import type { CodexTurnRequest } from "../src/daemon/codex-app-server-turn.js";
import type { RpcId } from "../src/daemon/codex-app-server-types.js";

export const FAKE_APP_SERVER = fileURLToPath(
  new URL("./fixtures/supervision-fake-codex-appserver.mjs", import.meta.url)
);
export const FAKE_THREAD_ID = "f5-thread-1";
export const FAKE_TURN_ID = "f5-turn-1";
export const SEEDED_THREAD_ID = "f5-thread-seeded";
export const PROMPT = "Reply exactly F5_OK. No tools.";
export const COMMAND_METHOD = "item/commandExecution/requestApproval";
export const FILE_METHOD = "item/fileChange/requestApproval";
export const ELICITATION_METHOD = "mcpServer/elicitation/request";

export type Message = Record<string, unknown>;

/** One fake App Server run: its streams, the file that logs what it received, and its exit. */
export interface FakeRun {
  child: ChildProcess;
  streams: AppServerStreams;
  logFile: string;
  dir: string;
  exited: Promise<number | null>;
}

export function spawnFakeAppServer(
  scenario: string,
  mcpState = "connected"
): FakeRun {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marc-codex-app-server-"));
  const logFile = path.join(dir, "messages.jsonl");
  fs.writeFileSync(logFile, "", "utf8");
  const child = spawn(process.execPath, [FAKE_APP_SERVER], {
    env: {
      ...process.env,
      FAKE_SCENARIO: scenario,
      FAKE_MCP_STATE: mcpState,
      FAKE_LOG_FILE: logFile,
      FAKE_THREAD_ID,
      FAKE_TURN_ID
    },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    shell: false
  });
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
  });
  return {
    child,
    streams: {
      input: child.stdout as Readable,
      output: child.stdin as Writable
    },
    logFile,
    dir,
    exited
  };
}

/** Stops the run, removes its files, and waits for the process to leave. */
export function cleanupRun(run: FakeRun): () => Promise<void> {
  return async () => {
    run.child.kill();
    await run.exited;
    fs.rmSync(run.dir, { recursive: true, force: true, maxRetries: 3 });
  };
}

/** Waits for the fake to finish its own steps, then reads what it received. */
export async function exitedLog(run: FakeRun): Promise<Message[]> {
  await run.exited;
  return readLog(run.logFile);
}

/** Kills the fake while it still waits for the driver, then reads what it received. */
export async function stopRun(run: FakeRun): Promise<Message[]> {
  run.child.kill();
  await run.exited;
  return readLog(run.logFile);
}

export function readLog(logFile: string): Message[] {
  return fs
    .readFileSync(logFile, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line): Message => JSON.parse(line));
}

/** The params of the first message the driver sent with this method. */
export function paramsOf(log: Message[], method: string): unknown {
  return log.find((message) => message.method === method)?.params;
}

/** The driver's answer to a server request, identified by its id. */
export function responseTo(log: Message[], id: RpcId): Message | undefined {
  return log.find(
    (message) => message.id === id && message.method === undefined
  );
}

export function turnRequest(
  overrides: Partial<CodexTurnRequest> = {}
): CodexTurnRequest {
  return {
    cwd: "C:/work",
    model: "gpt-test",
    sandbox: "workspace-write",
    trustScope: { cwd: "C:/work", convention: "windows" },
    reasoningEffort: "high",
    prompt: PROMPT,
    approvalTimeoutMs: 5000,
    clientVersion: "0.0.0-test",
    onThreadId: async () => undefined,
    onApproval: () => "decline",
    ...overrides
  };
}
