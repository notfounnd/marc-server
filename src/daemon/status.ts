import type { ServerResponse } from "node:http";
import type {
  DaemonConfig,
  DaemonLease,
  WorkspaceInfo,
  WorkspaceStatus
} from "../core/types.js";
import { json, text } from "./http.js";
import { pruneExpiredLeases } from "./leases.js";
import { DaemonStore } from "./store.js";
import { UiEventBus } from "./events.js";

/** Reads the status of one registered workspace. Production reads the workspace; tests inject a fake. */
export type WorkspaceStatusReader = (
  rootPath: string
) => Promise<WorkspaceStatus>;

/** What the daemon module reports. It reads no workspace. */
type DaemonModuleInput = {
  config: DaemonConfig;
  store: DaemonStore;
  events: UiEventBus;
  leases: Map<string, DaemonLease>;
  startedAt: string;
  lastExternalActivityAt: string;
};

/** The full status also reads the status of every registered workspace. */
type DaemonStatusInput = DaemonModuleInput & {
  readWorkspaceStatus: WorkspaceStatusReader;
};

/** One `/api/status` request, with the lease pruning and the runtime sync that run before the answer. */
export type StatusRequestInput = DaemonStatusInput & {
  syncRuntimeState: () => Promise<void>;
};

export type StatusScope = "full" | "daemon";

const STATUS_SCOPES = new Map<string, StatusScope>([["daemon", "daemon"]]);

export const UNSUPPORTED_SCOPE_MESSAGE =
  "Unsupported status scope. Use scope=daemon, or omit the parameter for the full status.";

const MEMORY_STATUS_PRIORITY: Array<
  WorkspaceStatus["modules"]["memory"]["status"]
> = [
  "degraded",
  "rebuilding",
  "preparing",
  "incompatible",
  "model_missing",
  "missing",
  "stale",
  "ready"
];

/** No `scope` is the full status. One known value selects its scope. Anything else is unsupported. */
export function statusScopeOf(
  values: readonly string[]
): StatusScope | undefined {
  if (values.length === 0) return "full";
  if (values.length > 1) return undefined;
  return STATUS_SCOPES.get(values[0]);
}

/** The daemon module. The full status and the light answer both report this object. */
function daemonModuleStatus(input: DaemonModuleInput) {
  const now = Date.now();
  return {
    status: "ready",
    pid: process.pid,
    mode: input.config.mode,
    uptimeMs: Math.max(0, now - Date.parse(input.startedAt)),
    url: `http://${input.config.host}:${input.config.port}`,
    dataDir: input.config.dataDir,
    tokenPath: input.config.tokenPath,
    fingerprint: input.config.fingerprint,
    autoIdleMs: input.config.autoIdleMs,
    idleForMs: Math.max(0, now - Date.parse(input.lastExternalActivityAt)),
    activeUiClients: input.events.clientCount(),
    leases: Array.from(input.leases.values())
  };
}

/** The light answer: the daemon module alone. It reads no workspace, so `ok` means that the daemon answered. */
export function daemonProbeStatus(input: DaemonModuleInput) {
  return {
    ok: true,
    sqlite: input.store.sqliteAvailable(),
    modules: { daemon: daemonModuleStatus(input) }
  };
}

export async function daemonStatus(input: DaemonStatusInput): Promise<unknown> {
  const workspaces = await input.store.listWorkspaces();
  const workspaceStatuses = await Promise.all(
    workspaces.map((workspace) => readWorkspace(input, workspace))
  );
  const threadIndexStatuses = workspaceStatuses.map(
    ([id, status]) => [id, status.modules.threadIndex] as const
  );
  const memoryStatuses = workspaceStatuses.map(
    ([id, status]) => [id, status.modules.memory] as const
  );
  const degraded = threadIndexStatuses.some(
    ([, status]) =>
      status.status === "degraded" || status.status === "unavailable"
  );

  return {
    ok: !degraded,
    sqlite: input.store.sqliteAvailable(),
    modules: {
      daemon: daemonModuleStatus(input),
      workspaceRegistry: { status: "ready", workspaceCount: workspaces.length },
      threadIndex: {
        status: degraded ? "degraded" : "ready",
        workspaces: Object.fromEntries(threadIndexStatuses)
      },
      memory: {
        status: aggregateMemoryStatus(workspaceStatuses),
        workspaces: Object.fromEntries(memoryStatuses)
      }
    }
  };
}

const STATUS_READERS: Record<
  StatusScope,
  (input: StatusRequestInput) => unknown
> = {
  full: daemonStatus,
  daemon: daemonProbeStatus
};

/** Answers `/api/status`. The scope is checked first, so a refused request writes nothing. */
export async function answerStatus(
  response: ServerResponse,
  url: URL,
  input: StatusRequestInput
): Promise<void> {
  const scope = statusScopeOf(url.searchParams.getAll("scope"));
  if (scope === undefined) {
    text(response, 400, UNSUPPORTED_SCOPE_MESSAGE);
    return;
  }
  pruneExpiredLeases(input.leases);
  await input.syncRuntimeState();
  json(response, 200, await STATUS_READERS[scope](input));
}

async function readWorkspace(
  input: DaemonStatusInput,
  workspace: WorkspaceInfo
) {
  const status = await input.readWorkspaceStatus(workspace.rootPath);
  return [workspace.id, status] as const;
}

function aggregateMemoryStatus(
  statuses: Array<readonly [string, WorkspaceStatus]>
): WorkspaceStatus["modules"]["memory"]["status"] {
  const memoryStatuses = statuses.map(
    ([, status]) => status.modules.memory.status
  );
  return (
    MEMORY_STATUS_PRIORITY.find((status) => memoryStatuses.includes(status)) ??
    "ready"
  );
}
