/**
 * Client adapters for the headless turns that the supervisor starts. Each adapter builds the launch,
 * the turn prompts and the reading of the output for one client. A dispatch table picks the adapter
 * by client, so a new client adds one adapter. Nothing here starts a process or does I/O: the executor
 * runs the launch and passes the output back to parseResult and failureReason.
 */

import { isRecord } from "./activation-rules.js";
import {
  clientEnv,
  commandFor,
  SESSION_FLAGS,
  type AgentLaunch,
  type LaunchMode,
  type ProfileClient,
  type ToolShell
} from "./agent-launch.js";
import {
  codexAppServerAdapter,
  type AppServerAdapter
} from "./codex-adapter.js";
import { CONTINUE_PROMPT, supervisedTurnPrompt } from "./turn-prompt.js";

export type HeadlessLaunchInput = {
  mode: LaunchMode;
  sessionId: string;
  prompt: string;
  /** The profile's model, passed as --model so the turn never runs on another one. */
  model: string;
  workspaceRoot: string;
  toolShell: ToolShell;
  baseEnv: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  /** Optional flags that take several values, such as --permission-prompt-tool and its name. They go last. */
  extraArgs?: readonly string[];
};

/**
 * "new" when the turn creates the native session, which then carries the full prompt once. "existing" when the turn
 * enters a session that already exists, so its prompt is only the new mention.
 */
export type PromptSession = "new" | "existing";

export type HeadlessPromptInput = {
  profile: string;
  threadId: string;
  messageId: string;
  author: string;
  session: PromptSession;
};

export type HeadlessResult = {
  sessionId: string;
  isError: boolean;
  subtype: string;
  permissionDenials: unknown[];
  totalCostUsd: number;
  durationMs: number;
  resultText: string;
};

export type ParseResult =
  | { status: "parsed"; result: HeadlessResult }
  | { status: "invalid_output" };

/** What the executor observed of one turn. The executor sets the flags; the adapter only classifies them. */
export type RunOutcome = {
  /** The deadline passed and the executor stopped the process tree. */
  timedOut: boolean;
  /** The process ended by a signal or a fault that no mARC path asked for. */
  crashed: boolean;
  /** The client executable was missing when the launch started. */
  missingClient: boolean;
  exitCode: number | undefined;
  parsed: ParseResult;
  stderr: string;
};

export type FailureReason =
  | "session_not_found"
  | "auth"
  | "client_missing"
  | "timeout"
  | "crashed"
  | "invalid_output"
  | "error"
  | "active_writer"
  | "daemon_restarted"
  | "codex_cli_missing"
  | "codex_probe_failed"
  | "codex_capability_missing"
  | "codex_workspace_untrusted"
  | "codex_workspace_not_approved"
  | "codex_required_mcp_failed";

/** A headless adapter: the launch is a process that prints its result once it ends. */
export interface ClientAdapter {
  readonly kind: "headless";
  readonly client: ProfileClient;
  headlessLaunch(input: HeadlessLaunchInput): AgentLaunch;
  headlessPrompt(input: HeadlessPromptInput): string;
  continuePrompt(): string;
  parseResult(stdout: string, expectedSessionId: string): ParseResult;
  failureReason(outcome: RunOutcome): FailureReason | undefined;
}

/**
 * Every adapter the supervisor can run. The kind names the executor: a headless process for the Claude
 * adapter, and an App Server thread over stdio for Codex. The two never share a parser or a launch.
 */
export type SupervisionAdapter = ClientAdapter | AppServerAdapter;

const SESSION_NOT_FOUND = /no conversation found/i;
const AUTH_HINT =
  /not logged in|\/login|invalid api key|authentication_error|401/i;

type ClaudeResultShape = {
  session_id: string;
  is_error: boolean;
  subtype: string;
  permission_denials: unknown[];
  total_cost_usd: number;
  duration_ms: number;
  result?: unknown;
};

const INVALID_OUTPUT: ParseResult = { status: "invalid_output" };

/**
 * The argument order of a headless turn. The positional prompt comes first, so a flag that takes
 * several values cannot swallow it. --permission-mode auto is the client's automatic mode. --bg is
 * never used, because it would create a copy of the session.
 */
export function claudeHeadlessArgs(input: HeadlessLaunchInput): string[] {
  return [
    input.prompt,
    "-p",
    "--output-format",
    "json",
    "--model",
    input.model,
    "--permission-mode",
    "auto",
    SESSION_FLAGS[input.mode],
    input.sessionId,
    ...(input.extraArgs ?? [])
  ];
}

function claudeHeadlessLaunch(input: HeadlessLaunchInput): AgentLaunch {
  return {
    command: commandFor("claude-code"),
    args: claudeHeadlessArgs(input),
    env: clientEnv(input),
    cwd: input.workspaceRoot
  };
}

function claudeHeadlessPrompt(input: HeadlessPromptInput): string {
  return supervisedTurnPrompt(input);
}

/**
 * Reads the JSON of one headless turn. The session_id must be the one the executor expects. Any other
 * shape, or a different session, is invalid output.
 */
export function parseClaudeResult(
  stdout: string,
  expectedSessionId: string
): ParseResult {
  const value = parseJson(stdout);
  if (!isClaudeResult(value)) return INVALID_OUTPUT;
  if (value.session_id !== expectedSessionId) return INVALID_OUTPUT;
  return {
    status: "parsed",
    result: {
      sessionId: value.session_id,
      isError: value.is_error,
      subtype: value.subtype,
      permissionDenials: value.permission_denials,
      totalCostUsd: value.total_cost_usd,
      durationMs: value.duration_ms,
      resultText: textOf(value.result)
    }
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isClaudeResult(value: unknown): value is ClaudeResultShape {
  if (!isRecord(value)) return false;
  return (
    typeof value.session_id === "string" &&
    typeof value.is_error === "boolean" &&
    typeof value.subtype === "string" &&
    Array.isArray(value.permission_denials) &&
    typeof value.total_cost_usd === "number" &&
    typeof value.duration_ms === "number"
  );
}

function textOf(value: unknown): string {
  if (typeof value !== "string") return "";
  return value;
}

type FailureRule = {
  reason: FailureReason;
  matches: (outcome: RunOutcome) => boolean;
};

/**
 * The first matching rule names the failure. Timeout and crash come before the output, so a
 * truncated JSON cannot hide them. A failure that no rule names is an error, never a guess.
 */
const FAILURE_RULES: readonly FailureRule[] = [
  { reason: "client_missing", matches: (outcome) => outcome.missingClient },
  { reason: "timeout", matches: (outcome) => outcome.timedOut },
  { reason: "crashed", matches: (outcome) => outcome.crashed },
  {
    reason: "session_not_found",
    matches: (outcome) => SESSION_NOT_FOUND.test(textOfOutcome(outcome))
  },
  {
    reason: "auth",
    matches: (outcome) => AUTH_HINT.test(textOfOutcome(outcome))
  },
  {
    reason: "invalid_output",
    matches: (outcome) => outcome.parsed.status === "invalid_output"
  }
];

/** The failure of a turn, or undefined when the turn succeeded. */
export function claudeFailureReason(
  outcome: RunOutcome
): FailureReason | undefined {
  if (isSuccess(outcome)) return undefined;
  const rule = FAILURE_RULES.find((candidate) => candidate.matches(outcome));
  return rule?.reason ?? "error";
}

function isSuccess(outcome: RunOutcome): boolean {
  if (outcome.missingClient || outcome.timedOut || outcome.crashed) {
    return false;
  }
  if (outcome.exitCode !== 0) return false;
  return outcome.parsed.status === "parsed" && !outcome.parsed.result.isError;
}

function textOfOutcome(outcome: RunOutcome): string {
  return `${outcome.stderr}\n${resultTextOf(outcome)}`;
}

function resultTextOf(outcome: RunOutcome): string {
  if (outcome.parsed.status === "invalid_output") return "";
  return outcome.parsed.result.resultText;
}

export const claudeCodeAdapter: ClientAdapter = {
  kind: "headless",
  client: "claude-code",
  headlessLaunch: claudeHeadlessLaunch,
  headlessPrompt: claudeHeadlessPrompt,
  continuePrompt: () => CONTINUE_PROMPT,
  parseResult: parseClaudeResult,
  failureReason: claudeFailureReason
};

/** The adapter table. A client without an adapter yields undefined, so its profiles are not supervised. */
const ADAPTERS = new Map<string, SupervisionAdapter>([
  [claudeCodeAdapter.client, claudeCodeAdapter],
  [codexAppServerAdapter.client, codexAppServerAdapter]
]);

export function adapterFor(
  client: string | undefined
): SupervisionAdapter | undefined {
  if (client === undefined) return undefined;
  return ADAPTERS.get(client);
}
