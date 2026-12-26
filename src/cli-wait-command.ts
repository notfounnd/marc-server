import { createHash, randomUUID } from "node:crypto";
import { participantsOf, policyOnOf } from "./core/activation-policy.js";
import { readThreadPolicy } from "./core/activation-policy-store.js";
import { listAgentProfilesInWorkspace } from "./core/agents.js";
import { clientOf } from "./core/agent-launch.js";
import type { WaitAuthor, WaitChain } from "./core/thread-mentions.js";
import type { AgentProfileSummary, WorkspaceInfo } from "./core/types.js";
import { resolveThreadId } from "./core/thread-resolution.js";
import {
  createWaitRuntimeDeps,
  workspaceInfoFor
} from "./core/thread-wait-runtime.js";
import {
  waitForMention,
  type ReservationPort,
  type ReservationReply,
  type WaitOptions,
  type WaitOutcome
} from "./core/thread-wait.js";
import { tryWithWorkspaceWriteLock } from "./core/write-coordination.js";
import { resolveWorkspace } from "./core/paths.js";
import type { GovernedConfig } from "./cli-wait-governed.js";
import {
  integerOption,
  requiredOption,
  textOption,
  type WaitValues
} from "./cli-wait-values.js";
import {
  EXIT_CODES,
  NEXT_STEP,
  reservationListsOf,
  type WaitStatus
} from "./cli-wait-status.js";

export type { WaitValues } from "./cli-wait-values.js";

export type WaitCommandOptions = {
  sessionDefault: string | undefined;
  print: (line: string) => void;
  /** The environment of the command. A turn the daemon runs once carries its run id here. */
  env: NodeJS.ProcessEnv;
  /** Test seam: the continuous outage that ends a governed wait. Defaults to the daemon window. */
  daemonWindowMs?: number;
};

type WaitInput = {
  workspaceRoot: string;
  threadId: string;
  mention: string;
  afterMessageId: string;
  maxChain: number;
  timeoutMinutes: number;
  sessionId: string | undefined;
  /** The wait id of a delegated wait, which names no session. */
  waitId: string | undefined;
  dataDir: string | undefined;
  daemonUrl: string | undefined;
};

type SessionLock = "held" | "busy" | "unavailable";

type WaitResult = {
  status: WaitStatus;
  threadId?: string;
  mention?: string;
  afterMessageId?: string;
  messageIds?: string[];
  authors?: WaitAuthor[];
  chain?: WaitChain;
  reservations?: ReservationReply[];
  sessionLock?: SessionLock;
  error?: string;
};

const DEFAULT_MAX_CHAIN = 3;
const DEFAULT_TIMEOUT_MINUTES = 480;
const POLL_MS = 2000;
const LOCK_STALE_MS = 30000;
const STOP_SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM"];

/** Runs `marc wait`. Prints exactly one JSON line and returns the exit code. */
export async function runWaitCommand(
  values: WaitValues,
  options: WaitCommandOptions
): Promise<number> {
  const controller = new AbortController();
  const stopListening = listenForStopSignals(controller);
  try {
    const result = await executeWait(values, options, controller.signal).catch(
      errorResult
    );
    options.print(toOutputLine(result, new Date()));
    return EXIT_CODES[result.status];
  } finally {
    stopListening();
  }
}

export function parseWaitInput(
  values: WaitValues,
  sessionDefault: string | undefined
): WaitInput {
  const waitId = textOption(values, "wait-id") || undefined;
  return {
    workspaceRoot: resolveWorkspace(textOption(values, "workspace")),
    threadId: requiredOption(values, "thread"),
    mention: requiredOption(values, "mention"),
    afterMessageId: requiredOption(values, "since"),
    maxChain: integerOption(
      values,
      "max-chain",
      DEFAULT_MAX_CHAIN,
      1,
      Infinity
    ),
    timeoutMinutes: integerOption(
      values,
      "timeout-minutes",
      DEFAULT_TIMEOUT_MINUTES,
      1,
      1440
    ),
    sessionId: sessionIdOf(values, sessionDefault, waitId),
    waitId,
    dataDir: textOption(values, "data-dir"),
    daemonUrl: textOption(values, "daemon-url")
  };
}

/**
 * A delegated wait names no session: the daemon takes the holder from the delegation. Naming both is an
 * error, and the session default of the environment never applies to a delegated wait.
 */
function sessionIdOf(
  values: WaitValues,
  sessionDefault: string | undefined,
  waitId: string | undefined
): string | undefined {
  if (waitId === undefined) {
    return (textOption(values, "session") ?? sessionDefault) || undefined;
  }
  if (textOption(values, "session") !== undefined) {
    throw new Error("--wait-id cannot be combined with --session.");
  }
  return undefined;
}

/**
 * The write lock of one waiter. A delegated wait locks by a hash of its id, so the id never reaches the
 * lock file name. A wait with neither a session nor a wait id takes no lock.
 */
function lockKeyOf(input: WaitInput, threadId: string): string | undefined {
  if (input.waitId !== undefined) {
    const digest = createHash("sha256").update(input.waitId).digest("hex");
    return `wait:${threadId}:delegated:${digest.slice(0, 16)}`;
  }
  if (input.sessionId !== undefined)
    return `wait:${threadId}:${input.sessionId}`;
  return undefined;
}

async function executeWait(
  values: WaitValues,
  options: WaitCommandOptions,
  signal: AbortSignal
): Promise<WaitResult> {
  // A turn the daemon runs once would hold its process until the deadline kills it, and its slot would wait for a
  // mention no one reads. It is refused before any parse, lock, reservation or daemon contact.
  if (options.env.MARC_SUPERVISOR_RUN_ID) return { status: "supervised_turn" };
  const input = parseWaitInput(values, options.sessionDefault);
  const base = { mention: input.mention, afterMessageId: input.afterMessageId };
  const resolution = await resolveThreadId(input.workspaceRoot, input.threadId);
  if (!resolution.ok) {
    return { status: "error", ...base, error: resolution.error.message };
  }

  const info = workspaceInfoFor(input.workspaceRoot);
  const profiles = await listAgentProfilesInWorkspace(info);
  const profile = profiles.find((candidate) => candidate.id === input.mention);
  if (profile === undefined) {
    return {
      status: "error",
      ...base,
      error: `Profile not found: ${input.mention}.`
    };
  }

  const threadId = resolution.threadId;
  if (await codexListeningOffFor(info, threadId, profile)) {
    return { status: "codex_listening_policy_off", ...base, threadId };
  }
  const governed = governedConfigOf(input, info, threadId);
  const run = await runWait(
    input,
    info,
    threadId,
    governed,
    signal,
    participantsOf(profiles),
    options.daemonWindowMs
  );
  return { ...base, threadId, ...run.outcome, sessionLock: run.sessionLock };
}

/**
 * A Codex profile listens for mentions only while the thread's activation policy is on. The profile named by
 * --mention is the listener, and its declared Client line decides its client. A profile without that line keeps
 * the manual flow: the client is never guessed from the model.
 */
async function codexListeningOffFor(
  info: WorkspaceInfo,
  threadId: string,
  profile: AgentProfileSummary
): Promise<boolean> {
  if (clientOf(profile) !== "codex") return false;
  return !policyOnOf(await readThreadPolicy(info, threadId));
}

/** The governed port's configuration. One run id per execution: a re-arm is a new delivery. */
function governedConfigOf(
  input: WaitInput,
  info: { id: string; rootPath: string },
  threadId: string
): GovernedConfig {
  return {
    workspaceRoot: info.rootPath,
    workspaceId: info.id,
    threadId,
    mention: input.mention,
    holder: input.sessionId,
    waitId: input.waitId,
    runId: randomUUID(),
    dataDir: input.dataDir,
    daemonUrl: input.daemonUrl,
    env: process.env
  };
}

async function runWait(
  input: WaitInput,
  info: ReturnType<typeof workspaceInfoFor>,
  threadId: string,
  governed: GovernedConfig,
  signal: AbortSignal,
  architects: readonly string[],
  daemonWindowMs?: number
): Promise<{
  outcome: WaitOutcome | { status: "already_waiting" };
  sessionLock: SessionLock;
}> {
  const waitOptions: WaitOptions = {
    afterMessageId: input.afterMessageId,
    mention: input.mention,
    architects,
    maxChain: input.maxChain,
    timeoutMs: input.timeoutMinutes * 60_000,
    pollMs: POLL_MS,
    signal,
    delegated: input.waitId !== undefined,
    daemonWindowMs
  };
  const port = lazyGovernedPort(governed);
  const loop = async (): Promise<WaitOutcome> =>
    waitForMention(waitOptions, {
      ...(await createWaitRuntimeDeps(info, threadId)),
      reservations: port
    });

  const lockKey = lockKeyOf(input, threadId);
  if (lockKey === undefined) {
    return { outcome: await loop(), sessionLock: "unavailable" };
  }
  const attempt = await tryWithWorkspaceWriteLock(
    info.marcPath,
    lockKey,
    loop,
    {
      staleAfterMs: LOCK_STALE_MS
    }
  );
  if (!attempt.acquired) {
    return { outcome: { status: "already_waiting" }, sessionLock: "busy" };
  }
  return { outcome: attempt.value, sessionLock: "held" };
}

/**
 * The governed port loads the daemon client only when a governed tick needs it, so a manual
 * wait never imports the daemon modules.
 */
function lazyGovernedPort(config: GovernedConfig): ReservationPort {
  let port: Promise<ReservationPort> | undefined;
  const load = (): Promise<ReservationPort> => {
    port ??= import("./cli-wait-governed.js").then((module) =>
      module.createGovernedPort(config)
    );
    return port;
  };
  return {
    check: async () => (await load()).check(),
    reserve: async (messageIds) => (await load()).reserve(messageIds)
  };
}

function toOutputLine(result: WaitResult, at: Date): string {
  const threadReference =
    result.threadId === undefined ? undefined : `marc://$${result.threadId}`;
  return JSON.stringify({
    status: result.status,
    exitCode: EXIT_CODES[result.status],
    threadId: result.threadId,
    threadReference,
    mention: result.mention,
    afterMessageId: result.afterMessageId,
    messageIds: result.messageIds,
    authors: result.authors,
    chain: result.chain,
    ...reservationListsOf(result.reservations),
    sessionLock: result.sessionLock,
    error: result.error,
    at: at.toISOString(),
    next: NEXT_STEP[result.status](
      result,
      threadReference ?? "the requested thread"
    )
  });
}

function errorResult(error: unknown): WaitResult {
  const message = error instanceof Error ? error.message : String(error);
  return { status: "error", error: message };
}

function listenForStopSignals(controller: AbortController): () => void {
  const stop = (): void => controller.abort();
  STOP_SIGNALS.forEach((signal) => process.on(signal, stop));
  return () => STOP_SIGNALS.forEach((signal) => process.off(signal, stop));
}
