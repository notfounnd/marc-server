/**
 * Runs one supervised turn of a Codex profile over an App Server thread. The executor finds the Codex CLI through
 * the resolver, checks its version and floor, starts its native binary over stdio, records the thread id before
 * the turn starts, answers approvals, stops the turn at the deadline, and ends the card from the server's own
 * turn result. The runner keeps the card rules. The native binary is the process the turn runs, so the process
 * identity of the MCP host is the one the supervisor already checks.
 */

import type { ChildProcess } from "node:child_process";
import type { SupervisionRecord } from "../core/activation-supervision-types.js";
import type { AppServerAdapter } from "../core/codex-adapter.js";
import type { ProjectScope } from "../core/codex-trust.js";
import { turnSpawnOptionsFor } from "../core/process-tree-kill.js";
import {
  failedTurnResult,
  type TurnResult
} from "../core/supervision-turn-outcome.js";
import {
  startCodexTurn,
  type CodexTurnRequest
} from "./codex-app-server-turn.js";
import { probeCodexExecutable } from "./codex-executable.js";
import { NODE_CODEX_FS, projectScopeOf } from "./codex-fs-port.js";
import type { CodexResolverPort } from "./codex-resolver.js";
import { codexTurnEnv } from "./codex-turn-env.js";
import { recordThreadIdIn } from "./codex-thread-record.js";
import { turnResultOf } from "./codex-turn-result.js";
import {
  reportFailedTurn,
  stderrTailOf,
  type StderrTail
} from "./codex-turn-stderr.js";
import { processesOf } from "./process-table-os.js";
import type { AppServerStreams } from "./codex-app-server-client.js";
import type { TurnPorts } from "./supervision-turn-process.js";
import {
  killProcessTree,
  killRunTree,
  settleRun,
  stopRunWatching,
  watchRun
} from "./supervision-turn-lifecycle.js";
import {
  isoOf,
  runningOf,
  turnPromptOf,
  type ActiveRun
} from "./supervision-turn-helpers.js";
import type {
  LaunchPlan,
  TurnHost,
  TurnScope
} from "./supervision-turn-steps.js";
import { STOP_GRACE_MS } from "../core/activation-turn-timeout.js";
import { DENY, approvalWindowMs } from "../core/supervision-permissions.js";
import { createCodexApprovalBridge } from "./codex-approval-bridge.js";
import type { PermissionStore } from "./supervision-permission-store.js";

/** The runs the runner watches: the App Server runs are registered beside the headless ones. */
export type RunRegistry = {
  add(active: ActiveRun): void;
  remove(runId: string): void;
};

export type AppServerRunContext = {
  host: TurnHost;
  scope: TurnScope;
  record: SupervisionRecord;
  plan: LaunchPlan;
  adapter: AppServerAdapter;
  /** The instant the time limit ends, in epoch milliseconds. */
  deadline: number;
  ports: TurnPorts;
  /** Finds the Codex CLI the turn starts from. It needs no setting from the user. */
  resolver: CodexResolverPort;
  registry: RunRegistry;
  /** Called once at the deadline, so the open approvals are denied as for a headless run. */
  onDeadline: () => void;
  /** The daemon's permission store. Each approval of the turn is opened in it, beside the Claude requests. */
  permissions: PermissionStore;
};

/** What the executor learned before the turn: the CLI version and origin, and the scope the trust check reads. */
type Launch = {
  clientVersion: string;
  clientOrigin: string;
  trustScope: ProjectScope;
};

const APP_SERVER_ARGS = ["app-server", "--listen", "stdio://"];

/**
 * Runs one App Server turn and ends its card. Nothing starts before the CLI is found, is the native binary, and is
 * at or above the supported floor. Each refusal ends the card with a readable failure and no process.
 */
export async function runAppServerTurn(
  ctx: AppServerRunContext
): Promise<void> {
  const cwd = ctx.plan.workspaceRoot;
  const resolution = await ctx.resolver.resolve({
    cwd,
    env: process.env,
    platform: process.platform,
    arch: process.arch
  });
  if (resolution.status === "diagnostic") {
    return endWithout(
      ctx,
      failedTurnResult(
        resolution.probeFailed === true
          ? "codex_probe_failed"
          : "codex_cli_missing",
        resolution.detail
      )
    );
  }
  const env = codexTurnEnv(
    process.env,
    ctx.plan.runId,
    process.platform,
    resolution.packageEnv
  );
  const probe = await probeCodexExecutable({
    executable: resolution.nativePath,
    ports: ctx.ports,
    cwd,
    env
  });
  if (probe.status === "unavailable") {
    return endWithout(
      ctx,
      failedTurnResult("codex_probe_failed", probe.detail)
    );
  }
  const launch: Launch = {
    clientVersion: probe.version ?? "unreadable",
    clientOrigin: resolution.origin,
    trustScope: await projectScopeOf(cwd, NODE_CODEX_FS, process.platform)
  };
  const child = ctx.ports.spawn(probe.path, APP_SERVER_ARGS, {
    ...turnSpawnOptionsFor(process.platform),
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"]
  });
  const stderr = stderrTailOf(child);
  const pid = await pidOf(child);
  if (pid === undefined) {
    return endWithout(ctx, failedTurnResult("client_missing"));
  }
  return runStarted(ctx, child, pid, launch, stderr);
}

async function runStarted(
  ctx: AppServerRunContext,
  child: ChildProcess,
  pid: number,
  launch: Launch,
  stderr: StderrTail
): Promise<void> {
  const startedAt = await startedAtOf(ctx.host, pid);
  if (startedAt === undefined) {
    killProcessTree(child, pid);
    await waitExit(child, ctx.ports);
    return endWithout(ctx, failedTurnResult("error"), stderr);
  }
  const started = await runningOf(ctx.host, ctx.scope, ctx.record, pid, {
    startedAt: isoOf(startedAt),
    deadlineAt: new Date(ctx.deadline).toISOString(),
    runningAt: ctx.host.now(),
    clientVersion: launch.clientVersion,
    clientOrigin: launch.clientOrigin
  });
  if (started === "closed") {
    // The thread closed under the turn: its state is gone, so nothing is written.
    killProcessTree(child, pid);
    await waitExit(child, ctx.ports);
    return;
  }
  if (started !== "done") {
    killProcessTree(child, pid);
    await waitExit(child, ctx.ports);
    return endWithout(ctx, failedTurnResult("error"), stderr);
  }
  const active: ActiveRun = {
    scope: ctx.scope,
    record: ctx.record,
    plan: ctx.plan,
    child,
    pid,
    deadline: ctx.deadline,
    timers: [],
    clientStartedAt: startedAt,
    timedOut: false,
    lostOwner: false,
    silent: false,
    stopped: false
  };
  ctx.registry.add(active);
  return converse(ctx, active, child, pid, launch, stderr);
}

/** Drives the turn over the server's stdio until its result, then stops the process and ends the card. */
async function converse(
  ctx: AppServerRunContext,
  active: ActiveRun,
  child: ChildProcess,
  pid: number,
  launch: Launch,
  stderr: StderrTail
): Promise<void> {
  const streams = streamsOf(child);
  if (streams === undefined) {
    killRunTree(active);
    ctx.registry.remove(ctx.plan.runId);
    await waitExit(child, ctx.ports);
    return endWithout(ctx, failedTurnResult("error"), stderr);
  }
  const handle = startCodexTurn(streams, requestOf(ctx, launch));
  watchRun(ctx.host, ctx.ports, active, () => {
    active.timedOut = true;
    ctx.onDeadline();
    // A deadline that comes before turn/start waits for the turn to start, then interrupts it.
    void handle.started.then(() => handle.interrupt()).catch(() => undefined);
  });
  const result = await handle.result;
  // The turn is over: its open approvals close before the card does, so a decision that comes later is refused.
  ctx.permissions.denyOpen(ctx.plan.runId, DENY.notSupervised);
  stopRunWatching(ctx.ports, active);
  ctx.registry.remove(ctx.plan.runId);
  child.stdin?.end();
  await waitExit(child, ctx.ports);
  killProcessTree(child, pid);
  const turn = turnResultOf(result, active, ctx.plan, ctx.adapter);
  reportFailedTurn(ctx.plan.runId, turn, {
    mcp: result.diagnostic,
    stderr: stderr.text()
  });
  return settleRun(ctx.host, ctx.scope, ctx.record, ctx.plan, active, turn);
}

/** The request of the turn: the profile's model, the high reasoning effort, the trust scope, and the approvals the App Server sends for a human answer. */
function requestOf(ctx: AppServerRunContext, launch: Launch): CodexTurnRequest {
  const { plan, host, scope, adapter } = ctx;
  const windowMs = approvalWindowMs(ctx.deadline - ctx.ports.now());
  return {
    cwd: plan.workspaceRoot,
    model: plan.model,
    sandbox: "workspace-write",
    trustScope: launch.trustScope,
    reasoningEffort: "high",
    runId: plan.runId,
    prompt: turnPromptOf(plan, adapter),
    threadId: plan.mode === "resume" ? plan.sessionId : undefined,
    approvalTimeoutMs: windowMs,
    clientVersion: launch.clientVersion,
    onThreadId: async (threadId) => {
      const status = await recordThreadIdIn(
        host,
        scope,
        plan.slot,
        { ownerToken: plan.ownerToken, generation: plan.generation },
        threadId
      );
      if (status !== "done") throw new Error("thread_id_not_recorded");
    },
    onApproval: createCodexApprovalBridge({
      permissions: ctx.permissions,
      runId: plan.runId,
      workspaceId: scope.workspace.id,
      threadId: scope.threadId,
      windowMs,
      deadline: ctx.deadline,
      now: () => ctx.ports.now()
    }),
    readiness: { deadlineAt: ctx.deadline, now: () => ctx.ports.now() }
  };
}

/** Ends a card that never reached a running turn, with no process to wait for. */
function endWithout(
  ctx: AppServerRunContext,
  result: TurnResult,
  stderr?: StderrTail
): Promise<void> {
  if (stderr !== undefined) {
    reportFailedTurn(ctx.plan.runId, result, { stderr: stderr.text() });
  }
  return settleRun(
    ctx.host,
    ctx.scope,
    ctx.record,
    ctx.plan,
    undefined,
    result
  );
}

function pidOf(child: ChildProcess): Promise<number | undefined> {
  return new Promise((resolve) => {
    child.once("spawn", () => resolve(child.pid));
    child.once("error", () => resolve(undefined));
  });
}

async function startedAtOf(
  host: TurnHost,
  pid: number
): Promise<number | undefined> {
  const table = await processesOf(host.sessions.processes).list();
  if (table.status !== "available") return undefined;
  return table.rows.find((row) => row.pid === pid)?.startedAt;
}

function streamsOf(child: ChildProcess): AppServerStreams | undefined {
  const input = child.stdout;
  const output = child.stdin;
  if (input === null || output === null) return undefined;
  return { input, output };
}

/** Waits for the process to exit, or for the grace period to end, whichever comes first. */
function waitExit(child: ChildProcess, ports: TurnPorts): Promise<void> {
  if (hasExited(child)) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = ports.setTimer(() => resolve(), STOP_GRACE_MS);
    child.once("exit", () => {
      ports.clearTimer(timer);
      resolve();
    });
  });
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}
