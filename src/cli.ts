#!/usr/bin/env node
// Daemon, MCP, and memory modules load on demand inside their handlers. The static
// imports below are the wait path only, which must not load core/memory.
import { runWaitCommand } from "./cli-wait-command.js";
import type {
  MemoryQueryMode,
  MemoryRebuildMode,
  MemorySourceType
} from "./core/memory/types.js";
import type { DaemonConfig } from "./core/types.js";

type MemoryModule = typeof import("./core/workspace-memory.js");

type ParsedArgs = {
  command?: string;
  args: string[];
  values: Record<string, string | boolean>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const [command, ...rest] = argv;
  const args: string[] = [];
  const values: Record<string, string | boolean> = {};

  for (let index = 0; index < rest.length; index += 1) {
    const item = rest[index];
    if (!item.startsWith("--")) {
      args.push(item);
      continue;
    }
    const key = item.slice(2);
    const next = rest[index + 1];
    if (!next || next.startsWith("--")) {
      values[key] = true;
      continue;
    }
    values[key] = next;
    index += 1;
  }

  return { command, args, values };
}

function stringValue(
  values: Record<string, string | boolean>,
  key: string
): string | undefined {
  const value = values[key];
  return typeof value === "string" ? value : undefined;
}

function numberValue(
  values: Record<string, string | boolean>,
  key: string
): number | undefined {
  const value = stringValue(values, key);
  return value ? Number(value) : undefined;
}

function usage(): never {
  console.error(`Usage:
  marc daemon [--host 127.0.0.1] [--port 4187] [--data-dir .marc-daemon] [--token <token>]
  marc daemon start|stop|restart|status [--host 127.0.0.1] [--port 4187] [--data-dir .marc-daemon]
  marc memory status|prepare|rebuild|recall|purge [--workspace <path>] [--mode incremental|full] [--query <text>] [--query-mode auto|literal] [--limit <n>] [--depth 0|1|2]
  marc memory deep --query <text> [--thread <id>] [--source-types summary,artifact,chat,rules,document] [--limit <n>] [--query-mode auto|literal]
  marc mcp [--workspace <path>] [--daemon-url http://127.0.0.1:4187] [--token <token>]
  marc wait --thread <id> --mention <agent-id> --since <messageId> [--workspace <path>] [--max-chain <n>] [--timeout-minutes <n>] [--session <id>]
  marc open --thread <id|suffix> --profile <agent-id> [--workspace <path>] [--data-dir <path>] [--daemon-url <url>] [--tool-shell bash|default] [--new] [--dry-run]
  marc codex-open --workspace <path> --thread <id|suffix> --profile <agent-id> [--data-dir <path>] [--daemon-url <url>]
  marc diagnose --thread <id|suffix> [--workspace <path>] [--data-dir <path>] [--daemon-url <url>] [--profile <agent-id>]`);
  process.exit(1);
}

function printResult(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

type DaemonCommandHandler = (config: DaemonConfig) => Promise<unknown>;

async function daemonCommandHandlers(): Promise<
  Record<string, DaemonCommandHandler>
> {
  const lifecycle = await import("./daemon/lifecycle.js");
  return {
    start: (config) =>
      lifecycle.startDetachedDaemon({ ...config, mode: "detached" }),
    stop: (config) => lifecycle.stopDaemon({ ...config, mode: "detached" }),
    restart: (config) =>
      lifecycle.restartDetachedDaemon({ ...config, mode: "detached" }),
    status: (config) =>
      lifecycle.getDaemonStatus({ ...config, mode: "detached" })
  };
}

async function handleDaemonCommand(parsed: ParsedArgs): Promise<void> {
  const action = parsed.args[0];
  const { loadDaemonConfig } = await import("./daemon/config.js");
  const config = await loadDaemonConfig({
    host: stringValue(parsed.values, "host"),
    port: numberValue(parsed.values, "port"),
    dataDir: stringValue(parsed.values, "data-dir"),
    token: stringValue(parsed.values, "token"),
    mode: parsed.values["detached-child"] === true ? "detached" : "foreground",
    autoIdleMs: numberValue(parsed.values, "auto-idle-ms")
  });

  const handler = action ? (await daemonCommandHandlers())[action] : undefined;
  if (handler) {
    printResult(await handler(config));
    return;
  }

  if (action && action !== "daemon") {
    usage();
  }

  const { runDaemon } = await import("./daemon/server.js");
  await runDaemon(config);
  console.log(`mARC daemon listening on http://${config.host}:${config.port}`);
  console.log(`Token: ${config.token}`);
}

type MemoryCommandHandler = (
  parsed: ParsedArgs,
  workspaceRoot: string
) => Promise<unknown>;

function memoryCommandHandlers(
  memory: MemoryModule
): Record<string, MemoryCommandHandler> {
  return {
    status: (_parsed, workspaceRoot) => memory.readMemoryStatus(workspaceRoot),
    prepare: (_parsed, workspaceRoot) => memory.prepareMemory(workspaceRoot),
    purge: (_parsed, workspaceRoot) => memory.purgeMemory(workspaceRoot),
    rebuild: (parsed, workspaceRoot) =>
      memory.rebuildMemory(workspaceRoot, memoryRebuildMode(parsed)),
    recall: (parsed, workspaceRoot) =>
      memory.recallMemory(workspaceRoot, {
        query: stringValue(parsed.values, "query") ?? "",
        queryMode: memoryQueryMode(parsed),
        limit: numberValue(parsed.values, "limit"),
        depth: numberValue(parsed.values, "depth")
      }),
    deep: (parsed, workspaceRoot) =>
      memory.deepMemory(workspaceRoot, {
        query: stringValue(parsed.values, "query") ?? "",
        threadId: deepStringValue(parsed, "thread"),
        sourceTypes: sourceTypesValue(parsed),
        queryMode: deepQueryMode(parsed),
        limit: deepLimitValue(parsed)
      })
  };
}

async function handleMemoryCommand(parsed: ParsedArgs): Promise<void> {
  const action = parsed.args[0];
  const memory = await import("./core/workspace-memory.js");
  const { runMemoryCommand } = await import("./cli-memory-command.js");
  const handler = action ? memoryCommandHandlers(memory)[action] : undefined;
  if (!handler) {
    usage();
  }
  if (action === "recall" && !stringValue(parsed.values, "query")) {
    usage();
  }
  if (action === "deep" && !stringValue(parsed.values, "query")) {
    usage();
  }
  if (action === "recall" && stringValue(parsed.values, "min-score"))
    throw new Error("--min-score was removed. Use --depth from 0 to 2.");

  const workspaceRoot =
    stringValue(parsed.values, "workspace") ?? process.cwd();
  await runMemoryCommand({
    run: () => handler(parsed, workspaceRoot),
    print: printResult,
    dispose: memory.disposeMemoryProviders
  });
}

function memoryRebuildMode(parsed: ParsedArgs): MemoryRebuildMode {
  const mode = stringValue(parsed.values, "mode");
  if (mode === undefined || mode === "incremental") return "incremental";
  if (mode === "full") return mode;
  throw new Error("Memory rebuild mode must be incremental or full.");
}

/** The comma-separated source types. The core rejects any name that is not a source type. */
function sourceTypesValue(parsed: ParsedArgs): MemorySourceType[] | undefined {
  const value = deepStringValue(parsed, "source-types");
  if (value === undefined) return undefined;
  return value
    .split(",")
    .map((sourceType) => sourceType.trim()) as MemorySourceType[];
}

/**
 * A deep option that takes a value. Given as a bare flag (`--thread` with no value), it is an error,
 * never a silent fallback: a missing thread would otherwise run the call unscoped.
 */
function deepStringValue(parsed: ParsedArgs, key: string): string | undefined {
  const value = parsed.values[key];
  if (value === true) throw new Error(`--${key} needs a value.`);
  return typeof value === "string" ? value : undefined;
}

function deepLimitValue(parsed: ParsedArgs): number | undefined {
  const value = deepStringValue(parsed, "limit");
  return value === undefined ? undefined : Number(value);
}

function deepQueryMode(parsed: ParsedArgs): MemoryQueryMode | undefined {
  deepStringValue(parsed, "query-mode");
  return memoryQueryMode(parsed);
}

function memoryQueryMode(parsed: ParsedArgs): MemoryQueryMode | undefined {
  const mode = stringValue(parsed.values, "query-mode");
  if (mode === undefined || mode === "auto") return mode;
  if (mode === "literal") return mode;
  throw new Error("Memory query mode must be auto or literal.");
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.command === "daemon") {
    await handleDaemonCommand(parsed);
    return;
  }

  if (parsed.command === "wait") {
    process.exitCode = await runWaitCommand(parsed.values, {
      sessionDefault: process.env.CLAUDE_CODE_SESSION_ID,
      print: (line) => console.log(line),
      env: process.env
    });
    return;
  }

  if (parsed.command === "codex-open") {
    const { runCodexOpenCommand, productionCodexOpenDeps } =
      await import("./cli-codex-open.js");
    process.exitCode = await runCodexOpenCommand(
      parsed.values,
      {
        print: (line) => console.log(line),
        writeWarning: (line) => console.error(line)
      },
      productionCodexOpenDeps()
    );
    return;
  }
  if (parsed.command === "open") {
    const { runOpenCommand } = await import("./cli-open-command.js");
    process.exitCode = await runOpenCommand(parsed.values, {
      print: (line) => console.log(line),
      writeWarning: (line) => console.error(line)
    });
    return;
  }

  if (parsed.command === "diagnose") {
    const { runDiagnoseCommand } = await import("./cli-diagnose-command.js");
    process.exitCode = await runDiagnoseCommand(parsed.values, {
      print: (line) => console.log(line)
    });
    return;
  }
  if (parsed.command === "mcp") {
    const { runMcpServer } = await import("./mcp/server.js");
    await runMcpServer({
      workspace: stringValue(parsed.values, "workspace"),
      daemonUrl: stringValue(parsed.values, "daemon-url"),
      token: stringValue(parsed.values, "token")
    });
    return;
  }

  if (parsed.command === "memory") {
    await handleMemoryCommand(parsed);
    return;
  }

  usage();
}

main().catch((error) => {
  console.error(
    error instanceof Error ? (error.stack ?? error.message) : String(error)
  );
  process.exit(1);
});
