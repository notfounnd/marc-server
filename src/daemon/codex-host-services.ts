/**
 * The daemon's Codex host services, assembled once: the registry of hosts, the controller that links to them, and the
 * usage ledger the idle sweep reads. The server injects these services into its routes, so the copy and the delivery
 * routes reach the same registry. The server closes its hosts when it closes, and the signal path waits for that.
 */
import type http from "node:http";
import {
  OS_PROCESS_TABLE,
  readCodexProcesses,
  type ProcessTablePort
} from "./process-table-os.js";
import { recoverHostedClients } from "./codex-host-recovery.js";
import {
  createCodexHostRegistry,
  type CodexHostRegistry,
  type CodexHostRegistryPorts,
  type HostAnswer
} from "./codex-host-registry.js";
import {
  CODEX_HOST_LAUNCH,
  type CodexHostLaunchPort
} from "./codex-host-launch.js";
import {
  PRODUCTION_HOST_PORTS,
  probeHost,
  type CodexHostLaunch
} from "./codex-host-process.js";
import {
  createHostController,
  type DeliveryAnswer,
  type HostController
} from "./codex-host-controller.js";
import { createHostUseLedger, type HostUseLedger } from "./codex-host-usage.js";
import { OS_CLIENTS_READER, type ClientsReader } from "./codex-host-clients.js";
import { createHostedOwners, type HostedOwners } from "./codex-host-owners.js";
import { hostHooksOf } from "./codex-host-hooks.js";
import { staleBoundOf } from "./codex-host-view.js";
import { probeFor, type SessionServices } from "./session-views.js";
import type { WorkspaceInfo } from "../core/types.js";
import type { HostOpen, HostOpenAnswer } from "./codex-host-sessions.js";
import { NODE_CODEX_FS, projectScopeOf } from "./codex-fs-port.js";
import {
  defaultSocketBase,
  recordFileOf,
  listenUrlOf,
  socketEndpointOf,
  workspaceKeyOf
} from "./codex-host-endpoint.js";
import { readHostRecord } from "./codex-host-record-file.js";
import type {
  CodexProcessesRead,
  ProcessIdentity
} from "../core/process-table.js";
import { readCodexCopyMode } from "../core/codex-copy-mode.js";
import type { ProjectScope } from "../core/codex-trust.js";
import {
  createCodexCopy,
  type CodexCopyMode,
  type CodexCopyPort
} from "./codex-host-copy.js";
import { PERMISSION_TIMEOUT_MS } from "../core/supervision-permissions.js";
import type { HostApprovals } from "./codex-host-approvals.js";
import type { SupervisionOptions } from "./supervision-runner.js";

/** The clock ports of the daemon: the production process ports, with timers that never keep the daemon alive. */
export const DAEMON_REGISTRY_PORTS: CodexHostRegistryPorts = {
  ...PRODUCTION_HOST_PORTS,
  setTimer: (fire, ms) => setTimeout(fire, ms).unref(),
  clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout)
};

/** What a test may replace. Production passes none of it. */
export type CodexHostOverrides = {
  launch?: CodexHostLaunchPort;
  /** The per-user socket base. Production uses the user's short folder; tests inject a temporary one. */
  socketBase?: string;
  probe?: (launch: CodexHostLaunch, endpoint: string) => Promise<boolean>;
  table?: ProcessTablePort;
  scopeOf?: (workspaceRoot: string) => Promise<ProjectScope>;
  clients?: ClientsReader;
  /** The copy mode of a workspace. Production reads codex.copyMode from its settings file; tests inject it. */
  copyMode?: (workspaceRoot?: string) => Promise<CodexCopyMode>;
  graceMs?: number;
  sweepMs?: number;
  /** How long the human has to answer a host request. Production uses the turns' window. */
  approvalWindowMs?: number;
  /** The Codex resumes the daemon reads once, when it starts. Production reads the OS table; tests inject theirs. */
  readResumes?: () => Promise<CodexProcessesRead>;
};

export type CodexHostServices = {
  hosts: CodexHostRegistry;
  usage: HostUseLedger;
  /** The Copy of a Codex session: its mode, and the remote resume line once the host answers. */
  copy: CodexCopyPort;
  /** Queues a text on a hosted Codex session by its native id, starting the host on demand. Each run is delivered once. */
  deliver(
    workspaceRoot: string,
    nativeSessionId: string,
    text: string,
    runId: string
  ): Promise<DeliveryAnswer>;
  /** The channel of a hosted Codex session by its native id: whether its host is linked, and whether it is subscribed. */
  channelOf(
    workspaceRoot: string,
    nativeSessionId: string
  ): { linked: boolean; subscribed: boolean };
  /** The generation of a workspace's host while it is ready, so the listening judgment can compare owners. */
  generationOf(workspaceRoot: string): number | undefined;
  /** The client URL of a workspace's host, which a resume names with --remote, whether or not the host is up. */
  endpointOf(workspaceRoot: string): string;
  /**
   * The host's own process as the daemon's record of the workspace's host shows it while it is up. The record is
   * written at each start and cleared at each exit, so a stopped host has none. Callers check it against the table.
   */
  identityOf(workspaceRoot: string): Promise<ProcessIdentity | undefined>;
  /** The state of a run's delivery on the workspace's host, or undefined when none was delivered. */
  deliveryState(
    workspaceRoot: string,
    runId: string
  ): "accepted" | "started" | "completed" | undefined;
  /** Starts the workspace's host on demand, then opens the thread on it. */
  open(workspaceRoot: string, open: HostOpen): Promise<HostOpenAnswer>;
  /** Binds the registry and the workspaces, so a stopped host frees the owners of its generation. */
  bindOwners(
    sessions: SessionServices,
    workspaces: () => Promise<WorkspaceInfo[]>
  ): void;
  /** Binds the supervisor's permissions and clock to the host approvals. Until it runs, the hosts never answer a request. */
  bindApprovals(
    supervision: Pick<SupervisionOptions, "now" | "permissions">,
    workspaces: () => Promise<WorkspaceInfo[]>
  ): void;
  /** Binds the listener of the hosts' channel changes, which names the workspace key of the host that changed. */
  bindChannels(listener: (workspaceKey: string) => void): void;
  /** Starts the host of each workspace that a live Codex client names, once when the daemon starts. */
  recoverStartup(): Promise<void>;
  /** Frees the owners of earlier generations, once when the daemon starts, before its hosts are reconciled. */
  releaseStaleOwners(): Promise<void>;
  /** Closes the hosts when the server closes. The stop is kept, so a signal can wait for it. */
  attach(server: http.Server): void;
  /** Resolves when the hosts of the last server close have stopped. */
  stopped(): Promise<void>;
};

const defaultScopeOf = (workspaceRoot: string): Promise<ProjectScope> =>
  projectScopeOf(workspaceRoot, NODE_CODEX_FS, process.platform);

export function createDaemonCodexServices(
  dataDir: string,
  overrides: CodexHostOverrides = {}
): CodexHostServices {
  const usage = createHostUseLedger();
  let owners: HostedOwners | undefined;
  /** Bound once the supervisor exists. The controller reads it when it opens a link, so a late bind still applies. */
  let approvals: HostApprovals | undefined;
  let listWorkspaces: (() => Promise<WorkspaceInfo[]>) | undefined;
  /** The mARC workspace id of each host key, refreshed before each host starts, so the gate reads it at once. */
  let workspaceIds = new Map<string, string>();
  const clientsOf = overrides.clients ?? OS_CLIENTS_READER;
  let channelListener: ((workspaceKey: string) => void) | undefined;
  const controller: HostController = createHostController({
    ports: PRODUCTION_HOST_PORTS,
    ledger: usage,
    get approvals() {
      return approvals;
    },
    scopeOf: overrides.scopeOf ?? defaultScopeOf,
    channelChanged: (workspaceKey) => channelListener?.(workspaceKey),
    recordSession: (workspaceRoot, session, listed) =>
      hosts.recordSession(workspaceRoot, session, listed),
    claim: async (workspaceRoot, session, generation) => {
      if (owners === undefined) return true;
      return owners.claim(workspaceRoot, session, generation);
    }
  });
  const socket = {
    base: overrides.socketBase ?? defaultSocketBase(),
    platform: process.platform
  };
  const endpointOf = (workspaceRoot: string): string =>
    listenUrlOf(socketEndpointOf(socket, dataDir, workspaceRoot));
  const hosts: CodexHostRegistry = createCodexHostRegistry({
    dataDir,
    socket,
    ports: DAEMON_REGISTRY_PORTS,
    table: overrides.table ?? OS_PROCESS_TABLE,
    launch: overrides.launch ?? CODEX_HOST_LAUNCH,
    probe:
      overrides.probe ??
      ((launch, endpoint) =>
        probeHost(PRODUCTION_HOST_PORTS, launch, endpoint)),
    usageOf: async (workspaceKey, endpoint) => {
      const reading = await clientsOf(endpoint);
      const attached = reading.status === "available" ? reading.count : 1;
      return { ...usage.useOf(workspaceKey), connections: attached };
    },
    graceMs: overrides.graceMs,
    sweepMs: overrides.sweepMs,
    hooks: hostHooksOf({ controller, owners: () => owners })
  });
  let shutdown: Promise<void> | undefined;
  /** Reads the mARC workspace ids by host key. Without a bound list the index stays empty, so no host answers. */
  const indexWorkspaces = async (): Promise<void> => {
    if (listWorkspaces === undefined) return;
    const workspaces = await listWorkspaces();
    workspaceIds = new Map(
      workspaces.map((workspace): [string, string] => [
        workspaceKeyOf(workspace.rootPath, process.platform),
        workspace.id
      ])
    );
  };
  /** Starts a workspace's host once the index is current, so its gate knows the workspace its requests belong to. */
  const ensureIndexed = async (workspaceRoot: string) => {
    await indexWorkspaces();
    return hosts.ensure(workspaceRoot);
  };
  /** Starts the workspace's host on demand, then opens the thread on it. Shared by the copy and the open. */
  const openOnHost = async (
    workspaceRoot: string,
    open: HostOpen
  ): Promise<HostOpenAnswer> => {
    const answer: HostAnswer = await ensureIndexed(workspaceRoot);
    if (answer.status === "refused") return answer;
    return controller.open(answer.workspaceKey, open);
  };
  /**
   * Frees the hosted owners of the workspace's key that are dead, before a copy reads the slot. The bound is read from
   * the entry in the same step as the owners' read, see staleBoundOf. A key with no entry frees nothing.
   */
  const releaseStale = async (workspaceRoot: string): Promise<void> => {
    const bound = staleBoundOf(hosts.entryViewOf(workspaceRoot));
    if (bound === undefined) return;
    await owners?.releaseOlder(
      workspaceKeyOf(workspaceRoot, process.platform),
      bound
    );
  };
  const copy = createCodexCopy(
    {
      ensure: ensureIndexed,
      answers: (workspaceKey) => controller.answers(workspaceKey),
      open: openOnHost,
      releaseStale
    },
    overrides.copyMode ?? readCodexCopyMode
  );

  return {
    hosts,
    usage,
    copy,
    deliver: async (workspaceRoot, nativeSessionId, text, runId) => {
      const key = workspaceKeyOf(workspaceRoot, process.platform);
      usage.adjust(key, "pendingReservations", 1);
      try {
        const answer = await ensureIndexed(workspaceRoot);
        if (answer.status === "refused")
          return { status: "refused", reason: answer.reason };
        return await controller.deliver(
          answer.workspaceKey,
          nativeSessionId,
          text,
          runId
        );
      } finally {
        usage.adjust(key, "pendingReservations", -1);
      }
    },
    deliveryState: (workspaceRoot, runId) =>
      controller.deliveryOf(
        workspaceKeyOf(workspaceRoot, process.platform),
        runId
      ),
    channelOf: (workspaceRoot, nativeSessionId) => {
      const key = workspaceKeyOf(workspaceRoot, process.platform);
      return controller.channelOf(key, nativeSessionId);
    },
    generationOf: (workspaceRoot) =>
      controller.generationOf(workspaceKeyOf(workspaceRoot, process.platform)),
    endpointOf,
    bindChannels: (listener) => {
      channelListener = listener;
    },
    recoverStartup: async () => {
      if (listWorkspaces === undefined) return;
      await recoverHostedClients({
        workspaces: listWorkspaces,
        endpointOf,
        readResumes: overrides.readResumes ?? (() => readCodexProcesses()),
        ensure: (workspaceRoot) => ensureIndexed(workspaceRoot)
      });
    },
    identityOf: async (workspaceRoot) => {
      const file = recordFileOf(
        dataDir,
        workspaceKeyOf(workspaceRoot, process.platform)
      );
      const record = await readHostRecord(file);
      return record?.host;
    },
    open: openOnHost,
    bindApprovals: (supervision, workspaces) => {
      listWorkspaces = workspaces;
      approvals = {
        permissions: supervision.permissions,
        ledger: usage,
        workspaceIdOf: (workspaceKey) => workspaceIds.get(workspaceKey),
        windowMs: overrides.approvalWindowMs ?? PERMISSION_TIMEOUT_MS,
        now: () => Date.parse(supervision.now())
      };
    },
    bindOwners: (sessions, workspaces) => {
      listWorkspaces = workspaces;
      owners = createHostedOwners({
        registry: sessions.registry,
        workspaces,
        probeOf: (workspace) => probeFor(sessions, workspace),
        hostId: sessions.presence.hostId,
        platform: process.platform
      });
    },
    releaseStaleOwners: async () => {
      await owners?.startup();
    },
    attach: (server) => {
      server.on("close", () => {
        shutdown = hosts.shutdown().catch(() => undefined);
      });
    },
    stopped: () => shutdown ?? Promise.resolve()
  };
}
