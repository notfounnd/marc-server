import type { WorkspaceInfo } from "../core/types.js";
import type { ActivationServices } from "./activation-views.js";
import type { SessionServices } from "./session-views.js";
import { REJUDGE_WAITING_REASONS } from "../core/activation-supervision.js";
import { workspaceKeyOf } from "./codex-host-endpoint.js";
import { HOST_TABLE_CACHE_MS } from "./presence.js";
import { PRESENCE_GRACE_MS } from "./supervision-facts.js";
import { runSupervisionPass, supervisionOf } from "./supervision-pass.js";
import {
  createReconciler,
  type ThreadTarget
} from "./supervision-reconcile.js";
import type { SupervisionOptions } from "./supervision-runner.js";
import { sweepThreadIn } from "./supervision-sweep.js";
import {
  startIn,
  type CardRef,
  type StartContext,
  type StartOutcome
} from "./supervision-start.js";
import { startHostedIn } from "./supervision-hosted-start.js";
import type { HostedCard } from "./supervision-hosted-cards.js";
import type { ThreadFile } from "./thread-store.js";

/** The expiry sweep runs this often, and its timer never keeps the process alive. */
export const SWEEP_INTERVAL_MS = 5 * 60_000;

/** An undecided card is looked at again this often. The timer never keeps the process alive. */
export const RECONCILE_RETRY_MS = 15_000;
/**
 * A channel change is judged after the host table has left its cache window, so the pass reads the table as it is now.
 * The margin keeps the read clear of the window's edge.
 */
export const SLOT_SETTLE_MS = HOST_TABLE_CACHE_MS + 250;
/**
 * A thread that holds a waiting card a slot change can clear (busy, not listening, unknown, conflict, or another host)
 * is re-judged at this interval, so a change that only a read shows is picked up. The timer exists only while such a
 * card does, and it never keeps the process alive.
 */
export const REJUDGE_INTERVAL_MS = 15_000;

export type SupervisionHost = {
  services: ActivationServices;
  sessions: SessionServices;
  options: SupervisionOptions;
  listWorkspaces(): Promise<WorkspaceInfo[]>;
  /** Tells the UI a thread's supervision state changed. */
  notify(workspace: WorkspaceInfo, threadId: string): void;
};

export type SupervisionService = {
  /** A change in a thread folder: one pass over that thread. A failed pass is ignored, as the listener must not throw. */
  onThreadChange(workspace: WorkspaceInfo, threadId: string): void;
  /**
   * A change in a host's channel (a link, a subscription, a turn): one settled pass over each thread of that workspace
   * that holds supervision records. Repeated changes before the pass join it.
   */
  onChannelChange(workspaceKey: string): void;
  /** The reconciliation of the start, then the startup pass; the pass at the grace's end; and the expiry sweep. */
  start(): void;
  stop(): void;
  /** Resolves when every pass and sweep started so far has finished, so the daemon can close cleanly. */
  idle(): Promise<void>;
  passAll(): Promise<void>;
  sweepAll(): Promise<void>;
  /** One reconciliation pass over every thread, as the start runs it; undecided cards are retried. */
  reconcileAll(): Promise<void>;
  /** One re-judge over the threads that hold a slot-dependent waiting card, as the timer runs it. */
  rejudgeAll(): Promise<void>;
  /** Whether the re-judge timer is running. It runs only while such a card exists. */
  rejudgeScheduled(): boolean;
};

export function createSupervisionService(
  host: SupervisionHost
): SupervisionService {
  const timers: NodeJS.Timeout[] = [];
  const inFlight = new Set<Promise<void>>();
  const reconciler = createReconciler({
    services: host.services,
    sessions: host.sessions,
    runner: host.options.runner,
    options: host.options
  });
  let retry: NodeJS.Timeout | undefined;
  let stopped = false;
  const settling = new Map<string, NodeJS.Timeout>();
  let rejudge: NodeJS.Timeout | undefined;
  const settleMs = host.options.settleMs ?? SLOT_SETTLE_MS;
  const rejudgeMs = host.options.rejudgeMs ?? REJUDGE_INTERVAL_MS;

  /** Runs one piece of background work and keeps it in flight until it ends, so idle can wait for it. */
  function run(work: () => Promise<void>): void {
    const pending: Promise<void> = work()
      .catch(() => undefined)
      .finally(() => inFlight.delete(pending));
    inFlight.add(pending);
  }

  async function passThread(
    workspace: WorkspaceInfo,
    threadId: string
  ): Promise<void> {
    if (stopped) return;
    const pass = await runSupervisionPass({
      services: host.services,
      sessions: host.sessions,
      options: host.options,
      workspace,
      threadId
    });
    if (pass.outcome === "changed") host.notify(workspace, threadId);
    await armIfWaiting(workspace, threadId);
    for (const card of pass.autoCards) {
      await startApproved(workspace, threadId, card);
    }
    for (const card of pass.hostedCards) {
      await startHosted(workspace, threadId, card);
    }
  }

  /**
   * Starts an awaiting card of an approved architect, judged in the same queue as an Approve. A refusal
   * writes nothing and leaves the card awaiting, so the next pass tries again; nothing retries at once.
   */
  async function startApproved(
    workspace: WorkspaceInfo,
    threadId: string,
    card: CardRef
  ): Promise<void> {
    const outcome = await startIn(
      startContextOf(workspace, threadId),
      "auto",
      card
    );
    handOff(workspace, threadId, outcome);
  }

  /**
   * Starts a delivery to a hosted Codex session through the queue. The runner then delivers it, and the
   * delivery ends the card: done when the session accepts it, failed with a readable reason otherwise.
   */
  async function startHosted(
    workspace: WorkspaceInfo,
    threadId: string,
    card: HostedCard
  ): Promise<void> {
    const outcome = await startHostedIn(
      startContextOf(workspace, threadId),
      card
    );
    handOff(workspace, threadId, outcome);
  }

  function startContextOf(
    workspace: WorkspaceInfo,
    threadId: string
  ): StartContext {
    return {
      services: host.services,
      sessions: host.sessions,
      options: host.options,
      workspace,
      threadId
    };
  }

  /** A started card goes to the runner. A refusal writes nothing, so nothing retries at once. */
  function handOff(
    workspace: WorkspaceInfo,
    threadId: string,
    outcome: StartOutcome
  ): void {
    if (outcome.started === undefined) return;
    host.options.runner.start({ workspace, threadId }, outcome.started);
    host.notify(workspace, threadId);
  }

  /** Threads are listed from their state files, so the pass writes nothing else in the workspace. */
  async function passAll(): Promise<void> {
    for (const workspace of await host.listWorkspaces()) {
      for (const scope of await host.services.threads.scopes(workspace.id)) {
        await passThread(workspace, scope.threadId);
      }
    }
  }

  async function sweepAll(): Promise<void> {
    if (stopped) return;
    const now = host.options.now();
    const workspaces = new Map(
      (await host.listWorkspaces()).map((workspace) => [
        workspace.id,
        workspace
      ])
    );
    for (const scope of await host.services.threads.scopes()) {
      const workspace = workspaces.get(scope.workspaceId);
      if (workspace === undefined) continue;
      const outcome = await sweepThreadIn(host.services, scope, now);
      if (outcome === "changed") host.notify(workspace, scope.threadId);
    }
  }

  /** Decides the cards the last daemon run left in starting or running. A card still undecided is retried. */
  async function reconcileAll(): Promise<void> {
    if (stopped) return;
    const targets: ThreadTarget[] = [];
    for (const workspace of await host.listWorkspaces()) {
      for (const scope of await host.services.threads.scopes(workspace.id)) {
        targets.push({ workspace, threadId: scope.threadId });
      }
    }
    const undecided = await reconciler.pass(targets);
    if (undecided > 0) scheduleRetry();
  }

  /** One pass over a thread after the change settles. A pass already waiting for the thread absorbs this change. */
  function settle(workspace: WorkspaceInfo, threadId: string): void {
    const key = JSON.stringify([workspace.id, threadId]);
    if (settling.has(key)) return;
    const timer = setTimeout(() => {
      settling.delete(key);
      run(() => passThread(workspace, threadId));
    }, settleMs);
    settling.set(key, timer);
  }
  async function settleWorkspaceOf(workspaceKey: string): Promise<void> {
    if (stopped) return;
    for (const workspace of await host.listWorkspaces()) {
      if (workspaceKeyOf(workspace.rootPath, process.platform) !== workspaceKey)
        continue;
      for (const scope of await host.services.threads.scopes(workspace.id)) {
        const view = await host.services.threads.read(scope);
        if (view.status !== "ready") continue;
        if (supervisionOf(view.file).records.length === 0) continue;
        if (holdsSlotWait(view.file)) armRejudge();
        settle(workspace, scope.threadId);
      }
    }
  }
  /** Whether a thread holds a waiting card whose reason a slot change can clear. */
  function holdsSlotWait(file: ThreadFile): boolean {
    return supervisionOf(file).records.some(
      (record) =>
        record.status === "waiting" &&
        REJUDGE_WAITING_REASONS.has(record.reason ?? "")
    );
  }
  /** Starts the re-judge timer once. It never keeps the process alive, and stop clears it. */
  function armRejudge(): void {
    if (stopped || rejudge !== undefined) return;
    rejudge = setInterval(() => run(rejudgeAll), rejudgeMs);
    rejudge.unref();
  }
  function disarmRejudge(): void {
    if (rejudge === undefined) return;
    clearInterval(rejudge);
    rejudge = undefined;
  }
  /** Arms the re-judge when the thread, as it stands after a pass, holds a card a slot change can clear. */
  async function armIfWaiting(
    workspace: WorkspaceInfo,
    threadId: string
  ): Promise<void> {
    const view = await host.services.threads.read({
      workspaceId: workspace.id,
      threadId
    });
    if (view.status === "ready" && holdsSlotWait(view.file)) armRejudge();
  }
  /** The threads of a workspace that hold such a card. A paused workspace has none to re-judge. */
  async function slotWaitingThreadsOf(
    workspace: WorkspaceInfo
  ): Promise<string[]> {
    const pause = await host.services.ledger.workspaceState(workspace.id);
    if (pause.status === "ready" && pause.paused) return [];
    const threadIds: string[] = [];
    for (const scope of await host.services.threads.scopes(workspace.id)) {
      const view = await host.services.threads.read(scope);
      if (view.status === "ready" && holdsSlotWait(view.file)) {
        threadIds.push(scope.threadId);
      }
    }
    return threadIds;
  }
  /**
   * One re-judge. Each such thread is settled through the channel change's queue, so a tick and a change for the same
   * thread make one pass. The timer stops when no such card is left, including for a paused or removed workspace.
   */
  async function rejudgeAll(): Promise<void> {
    if (stopped) return;
    let found = 0;
    for (const workspace of await host.listWorkspaces()) {
      for (const threadId of await slotWaitingThreadsOf(workspace)) {
        found += 1;
        settle(workspace, threadId);
      }
    }
    if (found === 0) disarmRejudge();
  }
  function scheduleRetry(): void {
    if (stopped) return;
    if (retry !== undefined) clearTimeout(retry);
    retry = setTimeout(() => run(reconcileAll), RECONCILE_RETRY_MS);
    retry.unref();
  }

  return {
    onThreadChange(workspace, threadId) {
      run(() => passThread(workspace, threadId));
    },
    onChannelChange(workspaceKey) {
      run(() => settleWorkspaceOf(workspaceKey));
    },
    start() {
      run(async () => {
        await reconcileAll();
        await passAll();
      });
      const remaining = Math.max(
        0,
        host.options.startedAt + PRESENCE_GRACE_MS - Date.now()
      );
      timers.push(setTimeout(() => run(passAll), remaining));
      const sweep = setInterval(() => run(sweepAll), SWEEP_INTERVAL_MS);
      sweep.unref();
      timers.push(sweep);
    },
    stop() {
      stopped = true;
      if (retry !== undefined) clearTimeout(retry);
      retry = undefined;
      for (const timer of timers) {
        clearTimeout(timer);
        clearInterval(timer);
      }
      timers.length = 0;
      for (const timer of settling.values()) clearTimeout(timer);
      settling.clear();
      disarmRejudge();
    },
    async idle() {
      while (inFlight.size > 0) {
        await Promise.all([...inFlight]);
      }
    },
    passAll,
    sweepAll,
    reconcileAll,
    rejudgeAll,
    rejudgeScheduled: () => rejudge !== undefined
  };
}
