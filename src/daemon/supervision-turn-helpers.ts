import type { ChildProcess } from "node:child_process";
import type {
  SupervisionRecord,
  SupervisionTurn
} from "../core/activation-supervision-types.js";
import type { SessionBinding } from "../core/session-slots.js";
import type { ChainPort } from "../core/client-chain-os.js";
import { claudeStartTextOf } from "../core/client-nearest.js";
import type {
  ClientAdapter,
  HeadlessPromptInput,
  PromptSession,
  RunOutcome
} from "../core/client-adapters.js";
import type { AdoptedRun } from "./supervision-adopted-run.js";
import type { PermissionTarget } from "./supervision-runner.js";
import type { SessionServices } from "./session-views.js";
import { runningIn, type ProcessMark } from "./supervision-turn-finish.js";
import type { RawOutput, TimerHandle } from "./supervision-turn-process.js";
import type {
  LaunchPlan,
  StepStatus,
  TurnHost,
  TurnScope
} from "./supervision-turn-steps.js";

/** A turn that is running: its process, its deadline and the timers that watch it. */
export type ActiveRun = {
  scope: TurnScope;
  record: SupervisionRecord;
  plan: LaunchPlan;
  child: ChildProcess;
  pid: number;
  deadline: number;
  timers: TimerHandle[];
  clientStartedAt: number | undefined;
  /** The OS start of the turn's process, read right after the spawn; absent when that read did not name a Claude. */
  osStartedAt?: string;
  timedOut: boolean;
  lostOwner: boolean;
  silent: boolean;
  stopped: boolean;
};

/**
 * The running write of a turn. A write that throws is reported as invalid, so the turn ends as an error
 * instead of leaving its card in starting.
 */
export async function runningOf(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord,
  pid: number,
  process: ProcessMark
): Promise<StepStatus> {
  try {
    return await runningIn(host, scope, record, pid, process);
  } catch {
    return "invalid";
  }
}

/** The start instant the agents source lists for a pid, in epoch milliseconds, or undefined when it lists none. */
export async function listedStartOf(
  presence: Pick<SessionServices["presence"], "agents">,
  pid: number
): Promise<number | undefined> {
  const agents = await presence.agents();
  if (agents.status !== "available") return undefined;
  return agents.processes.find((candidate) => candidate.pid === pid)?.startedAt;
}

/**
 * The OS start of a turn's own process, read right after its spawn. The child handle must be open both before the read
 * and after it: while the handle is open the pid is still this process and cannot have been reused, so a start read
 * in between belongs to it. A child that has exited, before or during the read, has no start.
 */
export async function osStartOfTurn(
  child: ChildHandle,
  pid: number,
  chain: ChainPort
): Promise<string | undefined> {
  if (hasExited(child)) return undefined;
  const start = await claudeStartTextOf(pid, chain);
  if (hasExited(child)) return undefined;
  return start;
}

/**
 * The listed start and the OS start of a turn's process, read at the same time. The turn is not running until both are
 * known, and a permission request from it is refused until then, so neither read waits for the other.
 */
export async function readTurnStarts(
  presence: Pick<SessionServices["presence"], "agents" | "clientChain">,
  child: ChildHandle,
  pid: number
): Promise<{ listed: number | undefined; osStartedAt: string | undefined }> {
  const [listed, osStartedAt] = await Promise.all([
    listedStartOf(presence, pid),
    osStartOfTurn(child, pid, presence.clientChain)
  ]);
  return { listed, osStartedAt };
}

/** The part of a child handle the start reads need: whether the child has exited. */
export type ChildHandle = Pick<ChildProcess, "exitCode" | "signalCode">;

function hasExited(child: ChildHandle): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

/** The ISO text of an epoch-millisecond instant, or undefined when there is none. */
export function isoOf(ms: number | undefined): string | undefined {
  if (ms === undefined) return undefined;
  return new Date(ms).toISOString();
}

/** The start instant the card recorded, or else the one the binding recorded for the same pid. */
export function knownStartOf(
  turn: SupervisionTurn,
  binding: SessionBinding | undefined
): number | undefined {
  if (turn.startedAt !== undefined) return Date.parse(turn.startedAt);
  if (binding?.owner.clientPid !== turn.pid) return undefined;
  return binding?.owner.clientStartedAt;
}

/**
 * The instant the presence grace of the process counts from: its start when one is known, else the instant
 * the card went running. Undefined only for a card that recorded neither.
 */
export function sinceOf(
  turn: SupervisionTurn,
  known: number | undefined
): number | undefined {
  if (known !== undefined) return known;
  if (turn.runningAt === undefined) return undefined;
  return Date.parse(turn.runningAt);
}

/** The facts a headless prompt is built from. A hosted delivery builds its prompt from the same ones. */
export type PromptFacts = Pick<
  LaunchPlan,
  "threadId" | "recipient" | "messageId" | "author" | "continuation"
>;

/** The texts a transport sends: the mention's text for a session, and the continue prompt. Both transports have them. */
export type TurnTexts = {
  prompt(input: HeadlessPromptInput): string;
  continuePrompt(): string;
};

/**
 * The text a headless turn sends. The rule is the same as the App Server one, see turnPromptOf.
 */
export function promptOf(plan: LaunchPlan, adapter: ClientAdapter): string {
  return turnPromptOf(plan, {
    prompt: (input) => adapter.headlessPrompt(input),
    continuePrompt: () => adapter.continuePrompt()
  });
}

/**
 * The text a turn sends, shared by the headless and the App Server transports. Only a continuation of an existing
 * session gets the continue prompt. A new session always gets its own text, even when the turn is a continuation,
 * so a session that was just created never receives the continue prompt.
 */
export function turnPromptOf(plan: LaunchPlan, texts: TurnTexts): string {
  if (plan.continuation && plan.mode === "resume") {
    return texts.continuePrompt();
  }
  return texts.prompt(promptInputOf(plan, sessionOf(plan.mode)));
}

/** A turn that creates its native session is "new"; a turn that resumes an existing one is "existing". */
export function sessionOf(mode: "new" | "resume"): PromptSession {
  return mode === "new" ? "new" : "existing";
}

/**
 * A hosted delivery sends a message into a session that the host already holds, so its prompt is always the
 * existing-session one.
 */
export function hostedPromptInputOf(plan: PromptFacts): HeadlessPromptInput {
  return promptInputOf(plan, "existing");
}

/** The facts every client's prompt is built from: the profile, the thread, the card's message, the author and the session. */
export function promptInputOf(
  plan: PromptFacts,
  session: PromptSession
): HeadlessPromptInput {
  return {
    profile: plan.recipient,
    threadId: plan.threadId,
    messageId: plan.messageId,
    author: plan.author,
    session
  };
}

/** What the executor saw of the process: a timeout and a kill by a signal are told apart, and a spawn error names a missing client. */
export function runOutcomeOf(
  raw: RawOutput,
  plan: LaunchPlan,
  adapter: ClientAdapter,
  active: ActiveRun | undefined
): RunOutcome {
  return {
    timedOut: active?.timedOut ?? false,
    crashed:
      raw.signal !== null &&
      !(active?.timedOut ?? false) &&
      !(active?.lostOwner ?? false),
    missingClient: raw.spawnError === "ENOENT",
    exitCode: raw.exitCode,
    parsed: adapter.parseResult(raw.stdout, plan.sessionId),
    stderr: raw.stderr
  };
}

/** The client's value of the process start time, from the agents source, when the source lists the pid. */
export async function startedAtOf(
  presence: SessionServices["presence"],
  active: ActiveRun
): Promise<number | undefined> {
  if (active.clientStartedAt !== undefined) return active.clientStartedAt;
  const agents = await presence.agents();
  if (agents.status !== "available") return undefined;
  active.clientStartedAt = agents.processes.find(
    (candidate) => candidate.pid === active.pid
  )?.startedAt;
  return active.clientStartedAt;
}

/**
 * The process a permission request of a launched turn must come from. A run whose owner was lost, that
 * stopped, or whose time limit has passed has no target, so the daemon refuses its requests.
 */
export function targetOfActive(
  active: ActiveRun,
  now: number
): PermissionTarget | undefined {
  if (active.stopped || active.lostOwner || active.silent) return undefined;
  if (now >= active.deadline) return undefined;
  return {
    workspaceId: active.scope.workspace.id,
    threadId: active.scope.threadId,
    pid: active.pid,
    startedAt: active.clientStartedAt,
    osStartedAt: active.osStartedAt,
    slot: active.plan.slot,
    generation: active.plan.generation,
    ownerToken: active.plan.ownerToken
  };
}

/** The same target for a run the daemon adopted after a restart: its process and its time limit. */
export function targetOfAdopted(
  run: AdoptedRun,
  now: number
): PermissionTarget | undefined {
  if (now >= run.deadline) return undefined;
  return {
    workspaceId: run.scope.workspace.id,
    threadId: run.scope.threadId,
    pid: run.pid,
    startedAt: run.startedAt,
    osStartedAt: run.osStartedAt,
    slot: run.slot,
    generation: run.generation,
    ownerToken: run.ownerToken
  };
}
