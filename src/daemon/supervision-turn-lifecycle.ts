/**
 * The lifecycle every supervised run shares, whatever its client: the deadline timer, the kill at the end of
 * the grace period, the owner heartbeat, and the end of the card. The headless runner and the App Server
 * executor watch their process through these functions, so the owner rules have one copy.
 */

import type { ChildProcess } from "node:child_process";
import { STOP_GRACE_MS } from "../core/activation-turn-timeout.js";
import type { SupervisionRecord } from "../core/activation-supervision-types.js";
import { treeKillFor } from "../core/process-tree-kill.js";
import type { TurnResult } from "../core/supervision-turn-outcome.js";
import { finishIn } from "./supervision-turn-finish.js";
import { startedAtOf, type ActiveRun } from "./supervision-turn-helpers.js";
import {
  isSameProcess,
  killTree,
  type TurnPorts
} from "./supervision-turn-process.js";
import type {
  LaunchPlan,
  TurnHost,
  TurnScope
} from "./supervision-turn-steps.js";

/** Refusals of the owner heartbeat that mean the thread is gone, so nothing is written any more. */
export const SILENT_REFUSALS: readonly string[] = [
  "thread_closed",
  "registry_invalid"
];

/** Starts the deadline, the kill at the end of the grace period, and the owner heartbeat of a live run. */
export function watchRun(
  host: TurnHost,
  ports: TurnPorts,
  active: ActiveRun,
  onDeadline: () => void
): void {
  const now = ports.now();
  active.timers.push(ports.setTimer(onDeadline, active.deadline - now));
  active.timers.push(
    ports.setTimer(
      () => killAtGraceEnd(active),
      active.deadline + STOP_GRACE_MS - now
    )
  );
  void beatRun(host, ports, active);
}

/** Clears the run's timers. The heartbeat stops at its next tick. */
export function stopRunWatching(ports: TurnPorts, active: ActiveRun): void {
  active.stopped = true;
  for (const timer of active.timers) ports.clearTimer(timer);
  active.timers.length = 0;
}

/** Stops the process tree of a run, only while the handle is still that process, so a reused pid is spared. */
export function killRunTree(active: ActiveRun): void {
  killProcessTree(active.child, active.pid);
}

/** Stops the tree of a process that is not yet a run, under the same identity check. */
export function killProcessTree(child: ChildProcess, pid: number): void {
  if (!isSameProcess(child, pid)) return;
  const planned = treeKillFor(pid, process.platform);
  if (planned.status === "planned") killTree(planned.plan);
}

/** Writes the end of a run's card. A run that the owner refusal silenced writes nothing. */
export async function settleRun(
  host: TurnHost,
  scope: TurnScope,
  record: SupervisionRecord,
  plan: LaunchPlan,
  active: ActiveRun | undefined,
  result: TurnResult
): Promise<void> {
  if (active?.silent) return;
  await finishIn(
    host,
    scope,
    record,
    plan.slot,
    result,
    active?.lostOwner ?? false,
    plan.ownerToken
  );
}

function killAtGraceEnd(active: ActiveRun): void {
  if (active.stopped) return;
  active.timedOut = true;
  killRunTree(active);
}

/** Renews the owner's binding with the process as its client. A refusal ends the run without a second owner. */
async function beatRun(
  host: TurnHost,
  ports: TurnPorts,
  active: ActiveRun
): Promise<void> {
  if (active.stopped) return;
  const reply = await host.sessions.registry.heartbeat({
    slot: active.plan.slot,
    generation: active.plan.generation,
    ownerToken: active.plan.ownerToken,
    clientPid: active.pid,
    clientStartedAt: await startedAtOf(host.sessions.presence, active)
  });
  if (reply.decision === "refused") {
    return onRefusal(active, reply.reason);
  }
  if (active.stopped) return;
  active.timers.push(
    ports.setTimer(() => void beatRun(host, ports, active), ports.heartbeatMs)
  );
}

function onRefusal(active: ActiveRun, reason: string): void {
  active.silent = SILENT_REFUSALS.includes(reason);
  active.lostOwner = !active.silent;
  killRunTree(active);
}
