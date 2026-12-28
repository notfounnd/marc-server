import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter, on, once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import {
  Client,
  type JSONRPCMessage,
  type Transport
} from "@modelcontextprotocol/client";

type ExitResult = { code: number | null; signal: NodeJS.Signals | null };

const COMMAND_ARGS: Record<"source" | "dist", string[]> = {
  source: ["--import", "tsx", "src/cli.ts", "mcp"],
  dist: ["dist/cli.js", "mcp"]
};

/**
 * Stdio transport for a real mARC MCP child. Messages nobody handles yet wait in
 * an event iterator; a read resolves with the next message or fails when the
 * child's stdout closes. The test never sets a deadline: the child's own exit
 * event ends the wait.
 */
export class McpTestProcess implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  readonly child: ChildProcessWithoutNullStreams;
  private readonly lines: readline.Interface;
  private readonly exit: Promise<ExitResult>;
  private readonly inbox = new EventEmitter();
  private readonly inboxIterator: AsyncIterator<unknown[]>;
  private sink: (message: JSONRPCMessage) => void;
  private errorText = "";

  get onmessage(): ((message: JSONRPCMessage) => void) | undefined {
    return this.sink;
  }

  set onmessage(handler: (message: JSONRPCMessage) => void) {
    this.sink = handler;
  }

  /** `scriptArgs` are the script that runs the MCP child, for a test that gives the child a parent of its own. */
  constructor(
    entry: "source" | "dist",
    workspace: string,
    environment: NodeJS.ProcessEnv = {},
    scriptArgs: string[] = []
  ) {
    const env = { ...process.env };
    delete env.MARC_DAEMON_URL;
    delete env.MARC_TOKEN;
    Object.assign(env, environment);
    this.child = spawn(
      process.execPath,
      [...scriptArgs, ...COMMAND_ARGS[entry], "--workspace", workspace],
      {
        cwd: process.cwd(),
        env,
        stdio: ["pipe", "pipe", "pipe"]
      }
    );
    this.inboxIterator = on(this.inbox, "message");
    this.sink = (message) => {
      this.inbox.emit("message", message);
    };
    this.exit = once(this.child, "exit").then(([code, signal]) => {
      this.onclose?.();
      return {
        code: code as number | null,
        signal: signal as NodeJS.Signals | null
      };
    });
    this.lines = readline.createInterface({ input: this.child.stdout });
    this.lines.on("line", (line) => this.receiveLine(line));
    void once(this.child.stdout, "close").then(() => {
      this.inbox.emit(
        "error",
        new Error(`MCP child closed its stdout. stderr: ${this.errorText}`)
      );
    });
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk: string) => {
      this.errorText = (this.errorText + chunk).slice(-4_000);
    });
    this.child.on("error", (error) => this.onerror?.(error));
  }

  async start(): Promise<void> {}

  async send(message: JSONRPCMessage): Promise<void> {
    assert.ok(!this.child.stdin.destroyed, "MCP test process stdin is closed.");
    assert.ok(
      !this.child.stdin.writableEnded,
      "MCP test process stdin is closed."
    );
    assert.ifError(
      await new Promise<Error | null | undefined>((resolve) => {
        this.child.stdin.write(`${JSON.stringify(message)}\n`, resolve);
      })
    );
  }

  async readMessage(): Promise<JSONRPCMessage> {
    const [message] = (await this.inboxIterator.next()).value as [
      JSONRPCMessage
    ];
    return message;
  }

  async close(): Promise<void> {
    await this.closeProcess();
  }

  closeProcess(): Promise<ExitResult> {
    this.child.stdin.end();
    return this.exit;
  }

  waitForExit(): Promise<ExitResult> {
    return this.exit;
  }

  get stderr(): string {
    return this.errorText;
  }

  private receiveLine(line: string): void {
    assert.notEqual(line.trim(), "", "MCP child wrote a blank stdout line.");
    this.sink(JSON.parse(line) as JSONRPCMessage);
  }
}

export async function startMcpTestClient(entry: "source" | "dist" = "source") {
  const workspace = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-mcp-client-")
  );
  const server = new McpTestProcess(entry, workspace);
  const client = new Client(
    { name: "mcp-migration-test", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } }
  );
  try {
    await client.connect(server);
  } catch (error) {
    // Cleanup of a failed connect must not hide the connect error itself.
    await Promise.allSettled([server.closeProcess()]);
    await fs.rm(workspace, { recursive: true, force: true });
    throw new Error("Could not connect MCP test client.", { cause: error });
  }
  return {
    client,
    server,
    workspace,
    close(): Promise<void> {
      return closeMcpTestClient(client, server, workspace);
    }
  };
}

export function toolJson<T>(result: {
  content: Array<{ type: string; text?: string }>;
}): T {
  return JSON.parse(toolText(result)) as T;
}

export function toolText(result: {
  content: Array<{ type: string; text?: string }>;
}): string {
  const text = result.content.find((item) => item.type === "text")?.text;
  assert.equal(
    typeof text,
    "string",
    "MCP tool result did not contain text content."
  );
  return text as string;
}

export async function repositoryFileExists(filePath: string): Promise<boolean> {
  const full = path.join(process.cwd(), filePath);
  const names = await fs.readdir(path.dirname(full));
  return names.includes(path.basename(full));
}

async function closeMcpTestClient(
  client: Client,
  server: McpTestProcess,
  workspace: string
): Promise<void> {
  const [clientClosed] = await Promise.allSettled([client.close()]);
  const [serverClosed] = await Promise.allSettled([server.closeProcess()]);
  await fs.rm(workspace, { recursive: true, force: true });
  assert.ifError((clientClosed as Partial<PromiseRejectedResult>).reason);
  assert.ifError((serverClosed as Partial<PromiseRejectedResult>).reason);
  assert.equal(
    (serverClosed as PromiseFulfilledResult<ExitResult>).value.code,
    0,
    `MCP child exited with a non-zero code: ${server.stderr}`
  );
}
