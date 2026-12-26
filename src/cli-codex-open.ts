/**
 * `marc codex-open`: the line that the Copy of a Codex session gives in remote mode. Run from any folder, it asks the
 * daemon for the workspace's Codex host, the session's owner and the native Codex the host runs from, as the Copy did
 * on click. It then runs that native client against the host's socket. This command never resolves Codex itself. The
 * terminal is inherited, no shell runs, and the client's exit code is kept.
 */
import { spawn } from "node:child_process";
import {
  connectDaemon,
  productionDaemonFiles,
  type DaemonFiles
} from "./cli-open-discovery.js";
import { parseOpenInput, type OpenValues } from "./cli-open-input.js";
import { OpenError } from "./cli-open-output.js";
import {
  createDaemonClient,
  type DaemonAccess,
  type DaemonClient,
  type DaemonReply
} from "./cli-open-session.js";
import {
  resolveThreadId,
  type ThreadResolution
} from "./core/thread-resolution.js";
import { workspaceInfoFor } from "./core/thread-wait-runtime.js";

/** How the native Codex client ended: its exit code, or the error code of a spawn that never started. */
export type NativeEnd =
  | { kind: "exited"; code: number }
  | { kind: "spawn_error"; code: string | undefined };

export type CodexOpenOutput = {
  print(line: string): void;
  writeWarning(line: string): void;
};

export type CodexOpenDeps = {
  env: NodeJS.ProcessEnv;
  daemonFiles: DaemonFiles;
  createClient: (access: DaemonAccess) => DaemonClient;
  spawnNative: (
    file: string,
    args: string[],
    env: NodeJS.ProcessEnv
  ) => Promise<NativeEnd>;
  /** Resolves the thread reference as `marc open` does: a full thread ID, or the 8-hex suffix of one. */
  resolveThread: (
    workspaceRoot: string,
    reference: string
  ) => Promise<ThreadResolution>;
  /** Keeps Ctrl+C and Ctrl+Break with the native client while it runs. The restore puts the defaults back. */
  interrupts: { ignore(): () => void };
};

type Opened =
  | {
      ok: true;
      workspaceRoot: string;
      socketUrl: string;
      sessionId: string;
      nativePath: string;
      packageEnv: Record<string, string>;
    }
  | { ok: false; message: string };

/** The sentence of a refused copy, by the daemon's reason. The reason is a fixed code of mARC, never server text. */
const NO_ID_YET =
  "This session has no Codex id yet. Let Codex name it, then run the command again.";
const NOT_RESPONDING = "Codex is not responding. Try again in a moment.";
const REFUSALS: Partial<Record<string, string>> = {
  copy_unavailable:
    "This daemon does not serve Codex remote mode. Restart it, then run the command again.",
  no_native_session: NO_ID_YET,
  native_session_pending: NO_ID_YET,
  unsupported_client: "This session's client cannot be opened in remote mode.",
  not_copyable: "This session cannot be opened right now.",
  resume_process_found:
    "A Codex process was started to resume this session. Wait for it to end, then run the command again.",
  resume_processes_conflict:
    "A Codex process was started to resume this session. Wait for it to end, then run the command again.",
  host_not_started: NOT_RESPONDING,
  host_not_ready: NOT_RESPONDING,
  host_not_responding: NOT_RESPONDING,
  host_connection_failed: NOT_RESPONDING,
  host_not_alive: NOT_RESPONDING,
  host_gone: NOT_RESPONDING,
  endpoint_path_too_long:
    "Remote mode cannot start here: the socket path is too long."
};
const GENERIC_REFUSAL = "The daemon refused to open this session.";
const NO_NATIVE =
  "The daemon did not give the location of the Codex client. Restart the daemon, then run the command again.";

/**
 * Opens a Codex session on the workspace's host through the Copy route, then runs the native client with the host's
 * socket and the session id. Every refusal prints its own sentence on stderr and returns exit code 1.
 */
export async function runCodexOpenCommand(
  values: OpenValues,
  output: CodexOpenOutput,
  deps: CodexOpenDeps
): Promise<number> {
  const opened = await openOnDaemon(values, deps);
  if (!opened.ok) return refuse(output, opened.message);
  // The command waits for its client, so an interrupt reaches the client's TUI and not this process.
  const restore = deps.interrupts.ignore();
  let end: NativeEnd;
  try {
    end = await deps.spawnNative(opened.nativePath, argsOf(opened), {
      ...withoutToken(deps.env),
      ...opened.packageEnv
    });
  } finally {
    restore();
  }
  if (end.kind === "spawn_error") {
    return refuse(output, `Codex did not start (${end.code ?? "unknown"}).`);
  }
  return end.code;
}

async function openOnDaemon(
  values: OpenValues,
  deps: CodexOpenDeps
): Promise<Opened> {
  try {
    const input = parseOpenInput(values, deps.env, deps.daemonFiles);
    const thread = await deps.resolveThread(
      input.workspaceRoot,
      input.requestedThread
    );
    if (!thread.ok) {
      return { ok: false, message: threadMessageOf(thread.error.code) };
    }
    const client = await connectDaemon(
      { explicitUrl: input.daemonUrl, dataDir: input.dataDir, env: deps.env },
      deps.daemonFiles,
      deps.createClient
    );
    const reply = await client.codexCopy(
      workspaceInfoFor(input.workspaceRoot).id,
      thread.threadId,
      input.profile
    );
    return answerOf(reply, input.workspaceRoot);
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
}

/** The sentence of a thread the command cannot name, by the resolver's fixed code. */
function threadMessageOf(code: string): string {
  if (code === "ambiguous_thread_id") {
    return "The thread reference matches more than one thread. Use the full thread ID.";
  }
  if (code === "invalid_thread_id") {
    return "The thread reference is not a valid thread ID.";
  }
  return "This thread was not found in the workspace.";
}

function answerOf(reply: DaemonReply, workspaceRoot: string): Opened {
  if (reply.status !== 200)
    return { ok: false, message: refusalOf(reply.body) };
  const fields = recordOf(reply.body);
  const socketUrl = textOf(fields?.socketUrl);
  const sessionId = textOf(fields?.sessionId);
  if (socketUrl === undefined || sessionId === undefined) {
    return { ok: false, message: GENERIC_REFUSAL };
  }
  const nativePath = textOf(fields?.nativePath);
  const packageEnv = textsOf(fields?.packageEnv);
  if (nativePath === undefined || packageEnv === undefined) {
    return { ok: false, message: NO_NATIVE };
  }
  return {
    ok: true,
    workspaceRoot,
    socketUrl,
    sessionId,
    nativePath,
    packageEnv
  };
}

function refusalOf(body: unknown): string {
  const reason = textOf(recordOf(body)?.reason) ?? "";
  return REFUSALS[reason] ?? GENERIC_REFUSAL;
}

/**
 * An input the command cannot use is named as the input, and a daemon out of reach or refusing the token is named as
 * the daemon. Both reasons are fixed codes of this command, never server text.
 */
function messageOf(error: unknown): string {
  if (error instanceof OpenError && error.status === "input_error") {
    return `The command input is not valid (${error.reason}).`;
  }
  if (error instanceof OpenError && error.reason === "token_missing") {
    return "No token was found for the mARC daemon. Check --data-dir and --daemon-url, then run the command again.";
  }
  if (error instanceof OpenError && error.reason === "token_rejected") {
    return "The mARC daemon did not accept this environment's token. Check --data-dir and --daemon-url, then run the command again.";
  }
  // Any other failure to reach the daemon, including a transport error whose socket text is never shown.
  return "The mARC daemon is not reachable. Start it, then run the command again.";
}

function argsOf(opened: Extract<Opened, { ok: true }>): string[] {
  return [
    "--cd",
    opened.workspaceRoot,
    "--remote",
    opened.socketUrl,
    "resume",
    opened.sessionId
  ];
}

function refuse(output: CodexOpenOutput, message: string): number {
  output.writeWarning(message);
  return 1;
}

export function productionCodexOpenDeps(): CodexOpenDeps {
  return {
    env: process.env,
    daemonFiles: productionDaemonFiles,
    createClient: (access) => createDaemonClient(access),
    spawnNative,
    resolveThread: (workspaceRoot, reference) =>
      resolveThreadId(workspaceRoot, reference),
    interrupts: { ignore: ignoreInterrupts }
  };
}

/**
 * Ignores Ctrl+C, and Ctrl+Break on Windows, until the returned restore runs. The console sends them to every process
 * on it, so the native client gets them, and this command waits for the client's exit instead of ending with it.
 */
export function ignoreInterrupts(): () => void {
  const ignore = (): void => undefined;
  const signals: NodeJS.Signals[] =
    process.platform === "win32" ? ["SIGINT", "SIGBREAK"] : ["SIGINT"];
  for (const signal of signals) process.on(signal, ignore);
  return () => {
    for (const signal of signals) process.off(signal, ignore);
  };
}

/** The daemon token stays with this command; the native client receives the rest of the environment only. */
function withoutToken(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (name !== "MARC_TOKEN") kept[name] = value;
  }
  return kept;
}

/** Runs the native client with the terminal inherited and no shell, so the TUI owns the keyboard. */
export function spawnNative(
  file: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<NativeEnd> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { stdio: "inherit", env, shell: false });
    child.once("error", (error: NodeJS.ErrnoException) => {
      resolve({ kind: "spawn_error", code: error.code });
    });
    child.once("exit", (code) => {
      resolve({ kind: "exited", code: code ?? 1 });
    });
  });
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** The managed-install variables the daemon gave: text values only. A standalone native gives none, which is `{}`. */
function textsOf(value: unknown): Record<string, string> | undefined {
  const fields = recordOf(value);
  if (fields === undefined) return undefined;
  const texts = Object.values(fields).every((item) => typeof item === "string");
  return texts ? (fields as Record<string, string>) : undefined;
}
