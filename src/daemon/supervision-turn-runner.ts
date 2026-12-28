import type { SupervisionRecord } from "../core/activation-supervision-types.js";
import {
  deadlineNotice,
  MINUTE_MS,
  STOP_GRACE_MS,
  type DeadlineNotice
} from "../core/activation-turn-timeout.js";
import type { ToolShell } from "../core/agent-launch.js";
import type { ClientAdapter } from "../core/client-adapters.js";
import { permissionLaunchArgs } from "../core/supervision-permissions.js";
import {
  errorTurnResult,
  turnResultOf,
  type TurnResult
} from "../core/supervision-turn-outcome.js";
import type {
  PermissionTarget,
  SupervisionRunner,
  SupervisionScope
} from "./supervision-runner.js";
import {
  launchTurn,
  type RawOutput,
  type TurnPorts
} from "./supervision-turn-process.js";
import { finishIn } from "./supervision-turn-finish.js";
import { watchAdopted, type AdoptedRun } from "./supervision-adopted-run.js";
import { recheckIn } from "./supervision-turn-second-pass.js";
import { deliverHosted } from "./supervision-hosted-deliver.js";
import { dispatchTurn, type TurnKind } from "./supervision-turn-dispatch.js";
import {
  isoOf,
  readTurnStarts,
  promptOf,
  runningOf,
  runOutcomeOf,
  targetOfActive,
  targetOfAdopted,
  type ActiveRun
} from "./supervision-turn-helpers.js";
import {
  killProcessTree,
  settleRun,
  stopRunWatching,
  watchRun
} from "./supervision-turn-lifecycle.js";
import { runAppServerTurn } from "./codex-turn-executor.js";
import { CODEX_RESOLVER, type CodexResolverPort } from "./codex-resolver.js";
import type { PermissionStore } from "./supervision-permission-store.js";
import type {
  LaunchPlan,
  TurnHost,
  TurnScope
} from "./supervision-turn-steps.js";

/** The runner of the daemon: it launches the approved turns and reports their deadline notices. */
export type TurnRunner = SupervisionRunner & {
  /** The deadline notice of a live run, or undefined when no run of that id is live. */
  notice(runId: string): DeadlineNotice | undefined;
  /** Takes over a running card the daemon found after a restart. A run already watched is not watched twice. */
  adopt(run: AdoptedRun): void;
  /** True while a turn is being launched, or is running or watched, so a reconciliation leaves it alone. */
  isLive(runId: string): boolean;
  /** The process a permission request of a live run must come from, or undefined when the run is not live. */
  permissionTarget(runId: string): PermissionTarget | undefined;
  /** Resolves when every turn started so far has ended, so the tests and the shutdown can wait for them. */
  idle(): Promise<void>;
};

export type TurnRunnerDeps = {
  host: () => TurnHost;
  ports: () => TurnPorts;
  /** Called once when a run reaches its deadline. The permission requests are denied here later. */
  onDeadline?: (runId: string) => void;
  /** Called once when a run ends, launched or adopted, for any reason. Its open permission requests are denied. */
  onTurnEnd?: (runId: string) => void;
  /** The Codex CLI finder, read at each turn. Absent uses the production resolver. */
  codexResolver?: () => CodexResolverPort;
  /** The daemon's permission store, where the approvals of an App Server turn are opened. */
  permissions: PermissionStore;
};

/** The shell of a supervised turn. It is the client's default, as the interactive launch uses it. */
const TURN_TOOL_SHELL: ToolShell = "default";

export function createSupervisionTurnRunner(deps: TurnRunnerDeps): TurnRunner {
  const runs = new Map<string, ActiveRun>();
  /** Adopted runs, so the notice and the permission target answer for them too. */
  const adopted = new Map<string, AdoptedRun>();
  /** Run ids whose start is in progress, from the start of the launch until its end. */
  const launching = new Set<string>();
  const inFlight = new Set<Promise<void>>();

  function track(work: Promise<void>): void {
    const pending: Promise<void> = work
      .catch(() => undefined)
      .finally(() => inFlight.delete(pending));
    inFlight.add(pending);
  }

  type TurnCall = {
    host: TurnHost;
    scope: TurnScope;
    record: SupervisionRecord;
  };

  /** The routes of a supervised turn by its kind: a hosted card is delivered, and a process card launches its client. */
  const ROUTES: Record<TurnKind, (call: TurnCall) => Promise<void>> = {
    hosted: ({ host, scope, record }) => deliverHosted(host, scope, record),
    process: ({ host, scope, record }) => launchProcess(host, scope, record)
  };

  async function execute(
    scope: SupervisionScope,
    record: SupervisionRecord
  ): Promise<void> {
    const turnScope: TurnScope = {
      workspace: scope.workspace,
      threadId: scope.threadId
    };
    return dispatchTurn(ROUTES, {
      host: deps.host(),
      scope: turnScope,
      record
    });
  }

  async function launchProcess(
    host: TurnHost,
    scope: TurnScope,
    record: SupervisionRecord
  ): Promise<void> {
    const outcome = await recheckIn(host, scope, record);
    if (outcome.status !== "launch") return;
    try {
      await runTurn(host, scope, record, outcome.plan);
    } finally {
      deps.onTurnEnd?.(outcome.plan.runId);
    }
  }

  async function runTurn(
    host: TurnHost,
    scope: TurnScope,
    record: SupervisionRecord,
    plan: LaunchPlan
  ): Promise<void> {
    const deadline = deps.ports().now() + plan.turnTimeoutMinutes * MINUTE_MS;
    const adapter = plan.adapter;
    if (adapter.kind === "app_server") {
      return runAppServerTurn({
        host,
        scope,
        record,
        plan,
        adapter,
        deadline,
        ports: deps.ports(),
        resolver: resolverOf(),
        registry: {
          add: (active) => runs.set(active.plan.runId, active),
          remove: (runId) => runs.delete(runId)
        },
        onDeadline: () => deps.onDeadline?.(plan.runId),
        permissions: deps.permissions
      });
    }
    return runHeadless(host, scope, record, plan, adapter, deadline);
  }

  /** The Codex CLI finder of a turn: the injected one when a test gives one, the production resolver otherwise. */
  function resolverOf(): CodexResolverPort {
    return deps.codexResolver?.() ?? CODEX_RESOLVER;
  }

  async function runHeadless(
    host: TurnHost,
    scope: TurnScope,
    record: SupervisionRecord,
    plan: LaunchPlan,
    adapter: ClientAdapter,
    deadline: number
  ): Promise<void> {
    const ports = deps.ports();
    const launch = adapter.headlessLaunch({
      mode: plan.mode,
      sessionId: plan.sessionId,
      prompt: promptOf(plan, adapter),
      model: plan.model,
      workspaceRoot: plan.workspaceRoot,
      toolShell: TURN_TOOL_SHELL,
      baseEnv: { ...process.env, MARC_SUPERVISOR_RUN_ID: plan.runId },
      platform: process.platform,
      extraArgs: permissionLaunchArgs()
    });
    const turn = launchTurn(ports, launch, process.platform);
    const pid = await turn.spawned;
    if (pid === undefined) {
      const raw = await turn.finished;
      return settle(host, scope, record, plan, adapter, raw, undefined);
    }
    const { listed, osStartedAt } = await readTurnStarts(
      host.sessions.presence,
      turn.child,
      pid
    );
    const started = await runningOf(host, scope, record, pid, {
      startedAt: isoOf(listed),
      osStartedAt,
      deadlineAt: new Date(deadline).toISOString(),
      runningAt: host.now()
    });
    if (started === "closed") {
      // The thread closed under the turn: its state is gone, so nothing is written.
      killProcessTree(turn.child, pid);
      await turn.finished;
      return;
    }
    if (started !== "done") {
      // The card could not be marked running. The turn ends as an error, through the same end, so the card
      // never stays in starting with a live process behind it.
      killProcessTree(turn.child, pid);
      await turn.finished;
      await finishIn(
        host,
        scope,
        record,
        plan.slot,
        errorTurnResult(),
        false,
        plan.ownerToken
      );
      return;
    }
    const active: ActiveRun = {
      scope,
      record,
      plan,
      child: turn.child,
      pid,
      deadline,
      timers: [],
      clientStartedAt: listed,
      osStartedAt,
      timedOut: false,
      lostOwner: false,
      silent: false,
      stopped: false
    };
    runs.set(plan.runId, active);
    watchRun(host, ports, active, () => deps.onDeadline?.(plan.runId));
    const raw = await turn.finished;
    stopRunWatching(ports, active);
    runs.delete(plan.runId);
    return settle(host, scope, record, plan, adapter, raw, active);
  }

  /** Writes the end of the turn, unless the thread closed under it. */
  function settle(
    host: TurnHost,
    scope: TurnScope,
    record: SupervisionRecord,
    plan: LaunchPlan,
    adapter: ClientAdapter,
    raw: RawOutput,
    active: ActiveRun | undefined
  ): Promise<void> {
    const run = runOutcomeOf(raw, plan, adapter, active);
    const result: TurnResult = turnResultOf(run, adapter, plan.lastCostUsd);
    return settleRun(host, scope, record, plan, active, result);
  }

  return {
    start(scope, record) {
      const runId = record.runId;
      if (runId !== undefined) launching.add(runId);
      track(
        execute(scope, record).finally(() => {
          if (runId !== undefined) launching.delete(runId);
        })
      );
    },
    notice(runId) {
      const deadline =
        runs.get(runId)?.deadline ?? adopted.get(runId)?.deadline;
      if (deadline === undefined) return undefined;
      return deadlineNotice(deps.ports().now(), deadline, STOP_GRACE_MS);
    },
    adopt(run) {
      if (adopted.has(run.runId)) return;
      adopted.set(run.runId, run);
      watchAdopted(
        {
          host: deps.host,
          ports: deps.ports,
          onDeadline: deps.onDeadline,
          onEnd: (runId) => {
            adopted.delete(runId);
            deps.onTurnEnd?.(runId);
          }
        },
        run
      );
    },
    permissionTarget(runId) {
      const now = deps.ports().now();
      const active = runs.get(runId);
      if (active !== undefined) return targetOfActive(active, now);
      const run = adopted.get(runId);
      if (run === undefined) return undefined;
      return targetOfAdopted(run, now);
    },
    isLive(runId) {
      return launching.has(runId) || runs.has(runId) || adopted.has(runId);
    },
    async idle() {
      while (inFlight.size > 0) {
        await Promise.all([...inFlight]);
      }
    }
  };
}
