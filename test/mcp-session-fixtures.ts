import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { McpTestProcess, toolJson } from "./mcp-process.js";
import { waitUntil } from "./wait-until.js";

export type SessionClient = {
  /** The pid of the process the MCP child runs under: the stand-in Claude Code process. */
  pid: number;
  call<Result>(name: string, args: Record<string, unknown>): Promise<Result>;
  close(): Promise<void>;
};

/**
 * A stand-in for the Claude Code CLI: a node process whose script sits in the package path, which runs its arguments
 * as its own child and passes its stdio through. Its process is classified as Claude Code on every platform.
 */
const STAND_IN_SOURCE = `const { spawn } = require("node:child_process");
const child = spawn(process.execPath, process.argv.slice(2), { stdio: ["pipe", "pipe", "pipe"] });
process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
child.on("exit", (code) => process.exit(code ?? 0));
`;

/** Writes the stand-in under a new temporary folder, at the path the Claude Code package uses, and returns its script. */
export async function writeClaudeStandIn(): Promise<string> {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-claude-stand-in-")
  );
  const script = path.join(
    root,
    "node_modules",
    "@anthropic-ai",
    "claude-code",
    "cli.js"
  );
  await fs.mkdir(path.dirname(script), { recursive: true });
  await fs.writeFile(script, STAND_IN_SOURCE, "utf8");
  return script;
}

/**
 * Starts a real MCP server process that believes it runs inside the given Claude Code session. The process runs under
 * the stand-in script, so its nearest Claude is the stand-in process.
 */
export async function startSessionClient(input: {
  workspace: string;
  daemonUrl: string;
  token: string;
  sessionId: string;
  standIn: string;
}): Promise<SessionClient> {
  const server = new McpTestProcess(
    "source",
    input.workspace,
    {
      CLAUDE_CODE_SESSION_ID: input.sessionId,
      MARC_DAEMON_URL: input.daemonUrl,
      MARC_TOKEN: input.token
    },
    [input.standIn]
  );
  const client = new Client(
    { name: "mcp-session-test", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } }
  );
  await client.connect(server);
  return {
    pid: server.child.pid ?? 0,
    async call<Result>(name: string, args: Record<string, unknown>) {
      const response = await client.callTool({ name, arguments: args });
      return toolJson<{ result: Result }>(response).result;
    },
    async close() {
      await client.close();
      await server.closeProcess();
    }
  };
}

/** Reads until the value satisfies the state the test expects, and returns that value. */
export async function readUntil<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean
): Promise<T> {
  let value: T | undefined;
  await waitUntil(
    async () => {
      value = await read();
      return done(value);
    },
    { timeoutMs: 20_000, intervalMs: 50, describe: () => "The expected state" }
  );
  return value as T;
}
