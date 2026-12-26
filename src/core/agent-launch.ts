/**
 * Pure launch builder for the agent client. It returns the command, argv, environment and
 * working directory of the client. It starts no process, never uses a shell, and never adds
 * a token. The environment loses the inherited CLAUDE* variables and MARC_TOKEN, so the agent
 * does not inherit the daemon token, and it gains the tool shell.
 */

import type { SlotStateName } from "./session-slots.js";
import type { AgentProfileSummary } from "./types.js";
import { newSessionPrompt } from "./turn-prompt.js";

export type LaunchMode = "new" | "resume";
export type ToolShell = "bash" | "default";

/** The clients a profile can name in its Client field. Only Claude Code launches a headless command; each client copies its own native command. */
export type ProfileClient = "claude-code" | "codex";

export type AgentLaunchInput = {
  client: "claude-code";
  mode: LaunchMode;
  sessionId: string;
  prompt?: string;
  workspaceRoot: string;
  toolShell: ToolShell;
  baseEnv: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
};

export type AgentLaunch = {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
};

/** Names removed from the inherited environment and the values set on it. */
export type EnvChanges = {
  removed: string[];
  set: Record<string, string>;
};

const COMMANDS: Record<AgentLaunchInput["client"], string> = {
  "claude-code": "claude"
};

/** The executable of a client. Launches never run it through a shell. */
export function commandFor(client: AgentLaunchInput["client"]): string {
  return COMMANDS[client];
}

/**
 * Without a `Client:` line, the profile's `Model:` prefix names the client that runs it. Only Claude
 * Code launches so far, so any other model maps to no client.
 */
const CLIENT_BY_MODEL_PREFIX: Record<string, ProfileClient> = {
  "claude-": "claude-code"
};

/**
 * Explicit `Client:` values with a supervision adapter. A value outside this map is unsupported, and it
 * never falls back to the model prefix. Each client builds its own copy command in session-launch.ts.
 */
const CLIENT_BY_EXPLICIT_NAME = new Map<string, ProfileClient>([
  ["claude-code", "claude-code"],
  ["codex", "codex"]
]);

/**
 * The client that runs a profile, or undefined when the client is unsupported or unknown. The
 * explicit `Client:` field comes first; the model prefix is the fallback when the field is absent.
 */
export function clientOf(
  profile: Pick<AgentProfileSummary, "model" | "client">
): ProfileClient | undefined {
  if (profile.client !== undefined) {
    return CLIENT_BY_EXPLICIT_NAME.get(profile.client);
  }
  return clientForModel(profile.model);
}

function clientForModel(model: string | undefined): ProfileClient | undefined {
  if (model === undefined) return undefined;
  const prefix = Object.keys(CLIENT_BY_MODEL_PREFIX).find((known) =>
    model.startsWith(known)
  );
  if (prefix === undefined) return undefined;
  return CLIENT_BY_MODEL_PREFIX[prefix];
}

export const SESSION_FLAGS: Record<LaunchMode, string> = {
  new: "--session-id",
  resume: "--resume"
};

/** The default leaves the client's own tool choice in place, so only bash is set. */
const TOOL_SHELL_ENV: Record<ToolShell, Record<string, string>> = {
  bash: { CLAUDE_CODE_USE_POWERSHELL_TOOL: "0" },
  default: {}
};

export function buildAgentLaunch(input: AgentLaunchInput): AgentLaunch {
  return {
    command: commandFor(input.client),
    args: launchArgs(input),
    env: clientEnv(input),
    cwd: input.workspaceRoot
  };
}

/** The environment a client receives: the inherited one without the stripped names, plus the tool-shell changes. */
export function clientEnv(
  input: Pick<AgentLaunchInput, "baseEnv" | "toolShell" | "platform">
): Record<string, string> {
  return { ...keptEnv(input), ...envChanges(input).set };
}

/** The same changes buildAgentLaunch makes, as names and constant values, for dry-run output. */
export function envChanges(
  input: Pick<AgentLaunchInput, "baseEnv" | "toolShell" | "platform">
): EnvChanges {
  const platform = input.platform ?? process.platform;
  return {
    removed: Object.keys(input.baseEnv).filter((name) =>
      isStrippedVariable(name, platform)
    ),
    set: { ...TOOL_SHELL_ENV[input.toolShell] }
  };
}

/**
 * The prompt is positional, so it comes first. Flags that take several values, such as
 * --allowedTools or --mcp-config, would otherwise swallow it, so any such flag goes after it.
 */
function launchArgs(input: AgentLaunchInput): string[] {
  return [...promptArgs(input), SESSION_FLAGS[input.mode], input.sessionId];
}

function promptArgs(input: AgentLaunchInput): string[] {
  if (input.mode !== "new" || input.prompt === undefined) return [];
  return [input.prompt];
}

function keptEnv(
  input: Pick<AgentLaunchInput, "baseEnv" | "platform">
): Record<string, string> {
  const platform = input.platform ?? process.platform;
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.baseEnv)) {
    if (value !== undefined && !isStrippedVariable(name, platform)) {
      kept[name] = value;
    }
  }
  return kept;
}

/**
 * Inherited variables the client must not receive: every CLAUDE* name and the daemon token.
 * Windows environment names are case-insensitive, so both names are matched without case there.
 */
export function isStrippedVariable(
  name: string,
  platform: NodeJS.Platform
): boolean {
  const folded = foldCase(name, platform);
  return folded.startsWith("CLAUDE") || folded === "MARC_TOKEN";
}

function foldCase(name: string, platform: NodeJS.Platform): string {
  if (platform !== "win32") return name;
  return name.toUpperCase();
}

/**
 * The initial prompt of a new session. `marc open` and the copied native command share this one
 * text, so the two paths start a session with the same instructions.
 */
export function initialPrompt(threadId: string, profile: string): string {
  return newSessionPrompt({ profile, threadId });
}

/** Only a new session receives the prompt. A resume never does. */
export function promptFor(
  mode: LaunchMode,
  threadId: string,
  profile: string
): string | undefined {
  if (mode !== "new") return undefined;
  return initialPrompt(threadId, profile);
}

/**
 * The native command that resumes an ended session. The UI copies it; mARC never runs it, and
 * the user runs it from the workspace folder.
 */
export function nativeResumeCommand(sessionId: string): string {
  return `${COMMANDS["claude-code"]} --resume ${sessionId}`;
}

/**
 * The native command that starts a new session with the initial prompt. The prompt is single
 * quoted, so the shell never expands the marc:// reference that it contains.
 */
export function nativeNewCommand(threadId: string, profile: string): string {
  const prompt = singleQuoted(initialPrompt(threadId, profile));
  return `${COMMANDS["claude-code"]} ${prompt}`;
}

/**
 * The native Codex command that resumes an ended session in the normal Codex TUI. The UI copies it, and
 * mARC never runs it. `--cd` names the workspace folder, so the line works from any folder. `--no-daemon` runs the
 * session without the shared server, and `--enable wake_on_agent_messages` lets a delegated wait wake the principal.
 * The line carries no config override: a partial mARC server entry breaks the App Server, so mARC does not write one.
 */
export function codexResumeCommand(
  sessionId: string,
  workspaceRoot: string
): string {
  return `codex --cd "${workspaceRoot}" --no-daemon --enable wake_on_agent_messages resume ${sessionId}`;
}

/**
 * The Codex command that resumes an ended session on the shared server, in the form the native remote was proven with:
 * the workspace folder and the address are double-quoted, so a path with spaces stays whole, and it carries no secret.
 */
export function codexRemoteCommandFor(
  socketUrl: string,
  sessionId: string,
  workspaceRoot: string
): string {
  return `codex --cd "${workspaceRoot}" --remote "${socketUrl}" resume ${sessionId}`;
}

export type CopyContext = {
  threadId: string;
  profile: string;
  nativeSessionId?: string;
};

/** The copy action by state. An ended session resumes; an unbound one starts a new session. */
const COPY_COMMANDS: Partial<
  Record<SlotStateName, (context: CopyContext) => string | undefined>
> = {
  ended: (context) => resumeText(context.nativeSessionId),
  unbound: (context) => nativeNewCommand(context.threadId, context.profile)
};

/**
 * The native Claude command the UI copies for a slot, or none when the slot is open or unknown.
 * mARC never runs it. A session started this way is bound by adoption, when the profile posts.
 */
export function copyCommandFor(
  state: SlotStateName,
  context: CopyContext
): { text: string } | undefined {
  const build = COPY_COMMANDS[state];
  if (!build) return undefined;
  const text = build(context);
  if (text === undefined) return undefined;
  return { text };
}

/**
 * The Codex copy action: only an ended session with its native id has a command, the resume line of
 * `codexResumeCommand` for the workspace folder. Any other state has none. A pending id never reaches
 * this function, because the launch part blocks it.
 */
export function codexCopyCommandFor(
  state: SlotStateName,
  context: CopyContext,
  workspaceRoot: string
): { text: string } | undefined {
  if (state !== "ended") return undefined;
  if (context.nativeSessionId === undefined) return undefined;
  return {
    text: codexResumeCommand(context.nativeSessionId, workspaceRoot)
  };
}

function resumeText(nativeSessionId: string | undefined): string | undefined {
  if (nativeSessionId === undefined) return undefined;
  return nativeResumeCommand(nativeSessionId);
}

/** One POSIX shell word: single quotes, with each embedded single quote closed, escaped and reopened. */
export function singleQuoted(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}
