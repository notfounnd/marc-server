/**
 * The daemon's controller of each workspace host. It keeps one link per generation, opened when the host is up with
 * sessions or when a session needs it. Every new link reopens each thread the host keeps, because a subscription
 * belongs to the connection that made it. The notifications of its turns feed the usage ledger, so a running turn keeps
 * its host in use. The link ends with the host, and a host that stops forgets its link and its turns.
 */
import type { HostSession } from "../core/codex-host-record.js";
import type { ProjectScope } from "../core/codex-trust.js";
import { readRecord, readString } from "./codex-app-server-types.js";
import { openHostLink, type HostApprovals } from "./codex-host-approvals.js";
import {
  advanceDeliveries,
  type Delivery,
  type HostState
} from "./codex-host-deliveries.js";
import { keepQueuedId, startQueuedEntries } from "./codex-host-queue.js";
import type { HostLink } from "./codex-host-link.js";
import {
  confirmBeforeDelivery,
  createReadinessWatch,
  refusalReasonOf
} from "./codex-mcp-readiness.js";
import {
  sessionMapOf,
  type HostStartInfo,
  type ReadyAnswer
} from "./codex-host-entry.js";
import {
  PROBE_REQUEST_MS,
  withTimeout,
  type HostProcessPorts
} from "./codex-host-process.js";
import {
  openThread,
  type HostOpen,
  type HostOpenAnswer
} from "./codex-host-sessions.js";
import type { HostUseLedger } from "./codex-host-usage.js";
import {
  TURN_NOTIFICATIONS,
  channelOfState,
  markTurn
} from "./codex-host-busy.js";

export type HostControllerDeps = {
  ports: HostProcessPorts;
  ledger: HostUseLedger;
  /**
   * The panel's ports for the host's approvals. Absent means the links never answer a server request, so the
   * approvals stay with the other clients.
   */
  approvals?: HostApprovals;
  /** Told when a host's channel changes: a link opens or drops, a session is subscribed or dropped, a turn starts or ends. */
  channelChanged?: (workspaceKey: string) => void;
  /** The trust scope of a workspace root, which the gate reads before every open. */
  scopeOf: (workspaceRoot: string) => Promise<ProjectScope>;
  /** Persists a session the controller opened, so a new generation of the host reopens it. */
  recordSession: (
    workspaceRoot: string,
    session: HostSession,
    listed?: boolean
  ) => Promise<void>;
  /**
   * Whether a session the host keeps may be reopened under this generation. The claim takes the session's pair, the
   * mARC thread and its native id, which finds the slot: its owner is this host's already, or the owner is taken for
   * this generation now. A session another live owner holds is not reopened. Absent means yes.
   */
  claim?: (
    workspaceRoot: string,
    session: HostSession,
    generation: number
  ) => Promise<boolean>;
};

export type HostController = {
  /** The registry's hook: a host is up. With sessions, its link and its threads come before it counts as ready. */
  hostReady(info: HostStartInfo): Promise<ReadyAnswer>;
  /** The registry's hook: a host stopped, so its link closes and its turns are forgotten. */
  hostStopped(workspaceKey: string): Promise<void>;
  /** Opens a thread on the host of a workspace key that is ready. */
  open(workspaceKey: string, open: HostOpen): Promise<HostOpenAnswer>;
  /** Whether the host answers an RPC now: a config/read on its link, which is opened first if needed. */
  answers(workspaceKey: string): Promise<boolean>;
  /**
   * Queues a text on a subscribed Codex session through thread/queue/add, by its native id. A run is delivered once: a
   * repeat with the same run returns the entry it already has and sends nothing.
   */
  deliver(
    workspaceKey: string,
    nativeSessionId: string,
    text: string,
    runId: string
  ): Promise<DeliveryAnswer>;
  /** The channel of a Codex session on a host, by its native id: whether a link is open, and whether it is subscribed. */
  channelOf(
    workspaceKey: string,
    nativeSessionId: string
  ): { linked: boolean; subscribed: boolean; busy?: boolean };
  /** A turn notification of a workspace's host: the entry the link feeds, exposed for the same path to be tested. */
  notify(workspaceKey: string, method: string, params: unknown): void;
  /** The generation of the host of a workspace key, while that host is ready. Absent when it is not. */
  generationOf(workspaceKey: string): number | undefined;
  /** The state of one run's delivery on a host: accepted, started or completed. Absent when none was delivered. */
  deliveryOf(
    workspaceKey: string,
    runId: string
  ): Delivery["state"] | undefined;
};

export type DeliveryAnswer =
  | {
      status: "accepted";
      runId: string;
      nativeSessionId: string;
      state: Delivery["state"];
    }
  | { status: "refused"; reason: string };

export function createHostController(deps: HostControllerDeps): HostController {
  const states = new Map<string, HostState>();
  /** The startup notifications of the shared server, for every thread it hosts. */
  const readiness = createReadinessWatch();

  function turnNotified(key: string, method: string, params: unknown): void {
    readiness.observe(method, params);
    const turnId = readString(readRecord(readRecord(params)?.turn)?.id);
    const event = TURN_NOTIFICATIONS[method];
    if (turnId === undefined || event === undefined) return;
    if (event === "started") deps.ledger.turnStarted(key, turnId);
    if (event === "ended") deps.ledger.turnEnded(key, turnId);
    const nativeSessionId = readString(readRecord(params)?.threadId);
    markTurn(states.get(key), event, nativeSessionId, turnId);
    deps.channelChanged?.(key);
    const state = states.get(key);
    if (state !== undefined)
      advanceDeliveries(state, method, turnId, nativeSessionId);
    if (state !== undefined && event === "ended") settleQueued(state, turnId);
    if (
      state !== undefined &&
      event === "ended" &&
      nativeSessionId !== undefined
    )
      askStart(state, nativeSessionId);
  }
  /** A turn of a thread ended: the App Server may hold its queue, so mARC asks its accepted entries to start. */
  function askStart(state: HostState, nativeSessionId: string): void {
    startQueuedEntries(state, state.link, nativeSessionId).catch(
      () => undefined
    );
  }

  /** A completed delivery leaves the queue count of the host. */
  function settleQueued(state: HostState, turnId: string): void {
    const done = [...state.deliveries.values()].find(
      (delivery) => delivery.turnId === turnId && delivery.state === "completed"
    );
    if (done === undefined) return;
    deps.ledger.adjust(state.info.workspaceKey, "queuedEntries", -1);
  }

  function ensureLink(state: HostState): Promise<HostLink | undefined> {
    if (state.link !== undefined) return Promise.resolve(state.link);
    if (state.linking === undefined) {
      state.linking = linkOf(state).finally(() => {
        state.linking = undefined;
      });
    }
    return state.linking;
  }

  async function linkOf(state: HostState): Promise<HostLink | undefined> {
    const key = state.info.workspaceKey;
    const link = await openHostLink(
      deps.ports,
      deps.approvals,
      state.info,
      state.sessions,
      (method, params) => turnNotified(key, method, params)
    );
    if (link === undefined) return undefined;
    state.link = link;
    void link.closed.then(() => dropLink(state, link));
    await reopenAll(state, link);
    deps.channelChanged?.(state.info.workspaceKey);
    return link;
  }

  function dropLink(state: HostState, link: HostLink): void {
    if (state.link !== link) return;
    state.link = undefined;
    deps.channelChanged?.(state.info.workspaceKey);
  }

  /** Reopens every thread the host keeps on a new link. A thread the gate refuses stays recorded, and is not subscribed. */
  async function reopenAll(state: HostState, link: HostLink): Promise<void> {
    const scope = await deps.scopeOf(state.info.root);
    for (const session of [...state.sessions.values()]) {
      if (!(await claimed(state, session))) {
        state.sessions.delete(session.nativeSessionId);
        await deps.recordSession(state.info.root, session, false);
        continue;
      }
      await openThread(link.client, scope, {
        kind: "resume",
        threadId: session.threadId,
        nativeSessionId: session.nativeSessionId
      });
    }
  }

  /**
   * A session that another live owner holds leaves this host, and is not reopened under the new generation. The claim
   * takes the whole pair, which names the slot; the reopen itself takes the native id.
   */
  async function claimed(
    state: HostState,
    session: HostSession
  ): Promise<boolean> {
    if (deps.claim === undefined) return true;
    return deps.claim(state.info.root, session, state.info.generation);
  }

  return {
    async hostReady(info) {
      const state: HostState = {
        info,
        sessions: sessionMapOf(info.sessions),
        deliveries: new Map()
      };
      states.set(info.workspaceKey, state);
      if (state.sessions.size === 0) return { status: "ready" };
      const link = await ensureLink(state);
      if (link === undefined)
        return { status: "refused", reason: "host_connection_failed" };
      return { status: "ready" };
    },

    async hostStopped(workspaceKey) {
      const state = states.get(workspaceKey);
      states.delete(workspaceKey);
      deps.ledger.clear(workspaceKey);
      if (state === undefined) return;
      deps.channelChanged?.(workspaceKey);
      const link = state.link;
      state.link = undefined;
      if (link !== undefined) await link.close();
    },

    async deliver(workspaceKey, nativeSessionId, text, runId) {
      const state = states.get(workspaceKey);
      if (state === undefined)
        return { status: "refused", reason: "host_not_ready" };
      const known = state.deliveries.get(runId);
      if (known !== undefined)
        return {
          status: "accepted",
          runId,
          nativeSessionId: known.nativeSessionId,
          state: known.state
        };
      if (!state.sessions.has(nativeSessionId))
        return { status: "refused", reason: "thread_not_subscribed" };
      const link = await ensureLink(state);
      if (link === undefined)
        return { status: "refused", reason: "host_connection_failed" };
      // The entry is recorded before the request: a turn that starts while the answer is in flight must find it.
      state.deliveries.set(runId, { nativeSessionId, state: "accepted" });
      deps.ledger.adjust(workspaceKey, "queuedEntries", 1);
      try {
        await confirmBeforeDelivery(readiness, link.client, nativeSessionId);
        const added = await link.client.request("thread/queue/add", {
          threadId: nativeSessionId,
          input: [{ type: "text", text, text_elements: [] }],
          clientUserMessageId: runId
        });
        keepQueuedId(state, runId, added);
      } catch (error) {
        state.deliveries.delete(runId);
        deps.ledger.adjust(workspaceKey, "queuedEntries", -1);
        return {
          status: "refused",
          reason: refusalReasonOf(error) ?? "queue_failed"
        };
      }
      askStart(state, nativeSessionId);
      return { status: "accepted", runId, nativeSessionId, state: "accepted" };
    },

    deliveryOf(workspaceKey, runId) {
      return states.get(workspaceKey)?.deliveries.get(runId)?.state;
    },

    channelOf(workspaceKey, nativeSessionId) {
      return channelOfState(states.get(workspaceKey), nativeSessionId);
    },
    notify: turnNotified,

    generationOf(workspaceKey) {
      return states.get(workspaceKey)?.info.generation;
    },

    async answers(workspaceKey) {
      const state = states.get(workspaceKey);
      if (state === undefined) return false;
      const link = await ensureLink(state);
      if (link === undefined) return false;
      try {
        await withTimeout(
          link.client.request("config/read", {
            cwd: state.info.root,
            includeLayers: false
          }),
          PROBE_REQUEST_MS
        );
        return true;
      } catch {
        return false;
      }
    },

    async open(workspaceKey, open) {
      const state = states.get(workspaceKey);
      if (state === undefined)
        return { status: "refused", reason: "host_not_ready" };
      const link = await ensureLink(state);
      if (link === undefined)
        return { status: "refused", reason: "host_connection_failed" };
      const scope = await deps.scopeOf(state.info.root);
      const answer = await openThread(link.client, scope, open);
      if (answer.status === "refused") return answer;
      const session: HostSession = {
        threadId: answer.threadId,
        nativeSessionId: answer.nativeSessionId
      };
      state.sessions.set(session.nativeSessionId, session);
      await deps.recordSession(state.info.root, session);
      return answer;
    }
  };
}
