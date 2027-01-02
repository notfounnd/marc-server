import http from "node:http";
import { URL } from "node:url";
import type { DaemonConfig, DaemonLease } from "../core/types.js";
import {
  disposeMemoryProviders,
  recallMemory
} from "../core/workspace-memory.js";
import {
  currentMarcRuntime,
  type MarcRuntime
} from "../mcp/listening-command.js";
import { daemonUrlFor } from "./config.js";
import {
  createDaemonCodexServices,
  type CodexHostServices
} from "./codex-host-services.js";
import { UiEventBus } from "./events.js";
import { authorized, json, serveStatic, text } from "./http.js";
import { patchDaemonRuntimeState } from "./lifecycle.js";
import { startDaemonProcess } from "./run.js";
import { handleLeaseRequest, installAutoIdleShutdown } from "./leases.js";
import { handleDaemonRoute } from "./routes.js";
import {
  createSessionPresence,
  type PresenceDependencies
} from "./presence.js";
import {
  createSessionRegistry,
  type RegistryDependencies
} from "./session-registry.js";
import type { SessionServices } from "./session-routes.js";
import { createActivationLedger } from "./activation-ledger.js";
import type { ActivationServices } from "./activation-routes.js";
import type { SupervisionOptions } from "./supervision-runner.js";
import {
  createSupervisionService,
  type SupervisionService
} from "./supervision-service.js";
import type { TurnRunner } from "./supervision-turn-runner.js";
import { judgmentChangeOf, wireSupervision } from "./supervision-wiring.js";
import { processesOf, type ProcessTablePort } from "./process-table-os.js";
import {
  closedThreadChecker,
  forgetIfClosed,
  removeClosedThreads
} from "./thread-cleanup.js";
import {
  createThreadStore,
  type ThreadStore,
  type ThreadStoreDependencies
} from "./thread-store.js";
import { createWorkspaceStore } from "./workspace-store.js";
import { writeFileAtomically } from "../core/write-coordination.js";
import { answerStatus, type WorkspaceStatusReader } from "./status.js";
import { readWorkspaceStatus } from "../core/workspace.js";
import { DaemonStore } from "./store.js";
import { renderUi } from "./ui.js";

/** Behavior the daemon routes call that tests may replace. Production uses the defaults. */
export type DaemonServerDependencies = {
  memoryRecall: typeof recallMemory;
  presence?: Partial<PresenceDependencies>;
  registry?: Partial<RegistryDependencies>;
  /** The runtime the copied `marc open` commands start from. Production reads this process. */
  marcRuntime?: () => MarcRuntime;
  /** The process table of the waiter's identity and of the turns' liveness. Production reads the operating system. */
  processes?: ProcessTablePort;
  /** The supervisor's runner, clock and ids. Production launches nothing yet; tests pass a fake runner. */
  supervision?: Partial<SupervisionOptions>;
  /** The Codex host services. Production builds them; a test passes its own to reach the registry. */
  codexHosts?: CodexHostServices;
  /** The status of each registered workspace, which the full status reads. Production reads the workspace; tests pass a counting fake. */
  workspaceStatus?: WorkspaceStatusReader;
};

const DEFAULT_DAEMON_DEPENDENCIES: DaemonServerDependencies = {
  memoryRecall: recallMemory
};

/** The HTTP server plus the drain that waits for the daemon's background index writes. */
export type DaemonServer = http.Server & {
  drainBackground(): Promise<void>;
  /** The supervisor, so a test can run its passes and sweeps without waiting for the file watcher. */
  supervision: SupervisionService;
  /** The thread store the daemon writes through, so a test edits a state file in the same queue. */
  threads: ThreadStore;
  /** The turn runner, so a test can start a held turn after it changed the state the second pass reads. */
  turnRunner: TurnRunner;
  /** The Codex host services: the registry of hosts, the controller and the usage ledger. */
  codexHosts: CodexHostServices;
};

export async function createDaemonServer(
  config: DaemonConfig,
  dependencies: DaemonServerDependencies = DEFAULT_DAEMON_DEPENDENCIES
): Promise<DaemonServer> {
  const store = await DaemonStore.open(config.dataDir);
  const codexHosts =
    dependencies.codexHosts ?? createDaemonCodexServices(config.dataDir);
  const leases = new Map<string, DaemonLease>();
  const stateDeps: ThreadStoreDependencies = {
    writeAtomic:
      dependencies.registry?.writeAtomic ??
      ((filePath, content) => writeFileAtomically(filePath, content)),
    now: dependencies.registry?.now ?? (() => new Date().toISOString()),
    isClosed: closedThreadChecker(store),
    changed: (scope) =>
      events.workspaceChanged(scope.workspaceId, scope.threadId)
  };
  const threads = createThreadStore(config.dataDir, stateDeps);
  const workspaces = createWorkspaceStore(config.dataDir, stateDeps);
  // The turns read the services and the sessions created below, when a turn starts.
  const { options: supervisionOptions, turnRunner } = wireSupervision({
    now: stateDeps.now,
    registry: dependencies.registry,
    supervision: dependencies.supervision,
    host: () => ({ services: activation, sessions, now: stateDeps.now }),
    changed: (workspaceId, threadId) =>
      events.workspaceChanged(workspaceId, threadId)
  });
  // The hosts read the supervisor's permissions when a link opens, so they bind here, after the supervisor exists.
  codexHosts.bindApprovals(supervisionOptions, () => store.listWorkspaces());
  const activation: ActivationServices = {
    threads,
    workspaces,
    ledger: createActivationLedger({ threads, workspaces }, stateDeps.now),
    supervision: supervisionOptions,
    readRegistry: (scope) => sessions.registry.read(scope)
  };
  const sessions: SessionServices = {
    codexCopy: codexHosts.copy,
    hosted: codexHosts,
    registry: createSessionRegistry(
      config.dataDir,
      dependencies.registry,
      threads
    ),
    presence: createSessionPresence({
      readProcesses: () => processesOf(dependencies.processes).list(),
      ...dependencies.presence
    }),
    leases,
    dataDir: config.dataDir,
    daemonUrl: () =>
      daemonUrlFor(config.host, listeningPort(server, config.port)),
    marcRuntime: dependencies.marcRuntime ?? currentMarcRuntime,
    processes: processesOf(dependencies.processes),
    isClosed: closedThreadChecker(store)
  };
  const startedAt = new Date().toISOString();
  let lastActivityAt = startedAt;
  let lastExternalActivityAt = startedAt;

  async function syncRuntimeState(): Promise<void> {
    if (config.mode !== "detached") return;
    await patchDaemonRuntimeState(config.dataDir, {
      lastActivityAt,
      activeUiClients: events.clientCount(),
      leases: Array.from(leases.values())
    });
  }

  function trackActivity(): void {
    lastActivityAt = new Date().toISOString();
    void syncRuntimeState().catch(() => undefined);
  }

  function trackExternalActivity(): void {
    lastExternalActivityAt = new Date().toISOString();
    trackActivity();
  }

  const events = new UiEventBus(trackActivity);
  const supervision = createSupervisionService({
    services: activation,
    sessions,
    options: supervisionOptions,
    listWorkspaces: () => store.listWorkspaces(),
    notify: (workspace, threadId) =>
      events.workspaceChanged(workspace.id, threadId)
  });
  events.onThreadFolderChange((workspace, threadId) => {
    forgetIfClosed(store, threads, workspace, threadId).catch(() => undefined);
    supervision.onThreadChange(workspace, threadId);
  });
  codexHosts.bindChannels((workspaceKey) =>
    supervision.onChannelChange(workspaceKey)
  );
  await sessions.registry.prepare();
  await removeClosedThreads(await store.listWorkspaces(), threads);
  for (const workspace of await store.listWorkspaces()) {
    await events.watchWorkspace(workspace);
  }
  supervision.start();

  async function serveUi(
    url: URL,
    response: http.ServerResponse
  ): Promise<void> {
    const staticServed = await serveStatic(url, response);
    if (staticServed) return;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(renderUi());
  }

  async function handleStatus(
    response: http.ServerResponse,
    url: URL
  ): Promise<void> {
    await answerStatus(response, url, {
      config,
      store,
      events,
      leases,
      startedAt,
      lastExternalActivityAt,
      readWorkspaceStatus: dependencies.workspaceStatus ?? readWorkspaceStatus,
      syncRuntimeState
    });
  }

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(
        request.url ?? "/",
        `http://${request.headers.host ?? "localhost"}`
      );
      if (request.method !== "GET" || url.pathname !== "/api/status") {
        trackExternalActivity();
      }

      if (request.method === "GET" && !url.pathname.startsWith("/api/")) {
        await serveUi(url, response);
        return;
      }

      if (!url.pathname.startsWith("/api/")) {
        text(response, 404, "Not found");
        return;
      }

      if (!authorized(request, url, config.token)) {
        text(response, 401, "Unauthorized");
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/events") {
        events.connect(response);
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/status") {
        await handleStatus(response, url);
        return;
      }

      if (
        await handleLeaseRequest({
          request,
          response,
          url,
          leases,
          trackExternalActivity
        })
      )
        return;

      if (request.method === "GET" && url.pathname === "/api/workspaces") {
        json(response, 200, await store.listWorkspaces());
        return;
      }

      const handled = await handleDaemonRoute({
        events,
        onJudgmentChange: judgmentChangeOf(supervision, activation),
        memoryRecall: dependencies.memoryRecall,
        request,
        response,
        activation,
        sessions,
        store,
        url,
        codexHosts
      });
      if (handled) return;

      text(response, 404, "Not found");
    } catch (error) {
      text(
        response,
        500,
        error instanceof Error ? error.message : String(error)
      );
    }
  });

  installAutoIdleShutdown({
    config,
    server,
    events,
    leases,
    syncRuntimeState,
    getLastExternalActivityAt: () => lastExternalActivityAt
  });

  server.on("close", () => {
    supervision.stop();
    events.close();
    void disposeMemoryProviders().catch(() => undefined);
  });
  codexHosts.bindOwners(sessions, () => store.listWorkspaces());
  codexHosts.attach(server);
  return Object.assign(server, {
    drainBackground: async () => {
      await events.idle();
      await supervision.idle();
    },
    supervision,
    threads,
    turnRunner,
    codexHosts
  });
}

/** The port the server listens on. Port 0 asks the system for one, so the bound address is read. */
function listeningPort(server: http.Server, configured: number): number {
  const address = server.address();
  if (address === null || typeof address === "string") return configured;
  return address.port;
}

export async function runDaemon(config: DaemonConfig): Promise<http.Server> {
  const server = await createDaemonServer(config);
  return startDaemonProcess(server, config);
}
