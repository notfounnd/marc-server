import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FAKE_APP_SERVER,
  fixturePorts,
  type ProbeKind,
  type Run
} from "./daemon-supervision-codex-spawn.js";
import type {
  SupervisionRecord,
  SupervisionStatus
} from "../src/core/activation-supervision-types.js";
import { codexAppServerAdapter } from "../src/core/codex-adapter.js";
import { slotKey, type SessionBinding } from "../src/core/session-slots.js";
import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import { createPermissionStore } from "../src/daemon/supervision-permission-store.js";
import type { PermissionStore } from "../src/daemon/supervision-permission-store.js";
import {
  DENY,
  type PermissionRequestView
} from "../src/core/supervision-permissions.js";
import type { AppServerRunContext } from "../src/daemon/codex-turn-executor.js";
import type { CodexResolverPort } from "../src/daemon/codex-resolver.js";
import { resolverOf } from "./daemon-supervision-codex-resolver.js";
import { START_MS, tableOf } from "./daemon-supervision-codex-table.js";

export { START_MS, tableOf };
import type { ActiveRun } from "../src/daemon/supervision-turn-helpers.js";
import type {
  LaunchPlan,
  TurnHost
} from "../src/daemon/supervision-turn-steps.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import type { Message } from "./daemon-codex-app-server-fixtures.js";

export { FAKE_APP_SERVER, fixturePorts, type ProbeKind, type Run };
export const RUN_ID = "run-codex-1";
export const MESSAGE_ID = "msg_mention_1";
export const RECIPIENT = "codex-software-architect";
export const WORKSPACE_ID = "ws-codex";
export const THREAD_ID = "thread-codex";
/** A time limit an hour ahead of the real clock, so a turn never reaches it unless a test asks for it. */
export const DEADLINE_MS = Date.now() + 60 * 60 * 1000;
export const PENDING = `pending:${RUN_ID}`;
export const SLOT = {
  workspaceId: WORKSPACE_ID,
  threadId: THREAD_ID,
  profile: RECIPIENT
};

export function bindingOf(overrides: Partial<SessionBinding>): SessionBinding {
  return {
    workspaceId: WORKSPACE_ID,
    threadId: THREAD_ID,
    profile: RECIPIENT,
    client: "codex",
    nativeSessionId: PENDING,
    nativeSessionPending: true,
    hostId: "host-1",
    origin: "supervisor",
    generation: 1,
    owner: { ownerToken: "owner-1" },
    boundAt: "2026-11-14T11:59:00.000Z",
    conflicts: [],
    ...overrides
  };
}

export function recordOf(status: SupervisionStatus): SupervisionRecord {
  return {
    messageId: MESSAGE_ID,
    messageAt: "2026-11-14T11:58:00.000Z",
    recipient: RECIPIENT,
    stage: "execution",
    status,
    createdAt: "2026-11-14T11:58:00.000Z",
    expiresAt: "2026-11-15T11:58:00.000Z",
    attempt: 1,
    runId: RUN_ID,
    turn: {
      generation: 1,
      mode: "new",
      fingerprint: "fingerprint-1",
      continuation: false
    }
  };
}

export function fileOf(
  binding: SessionBinding,
  status: SupervisionStatus
): ThreadFile {
  return {
    version: 1,
    generation: 1,
    slots: { [slotKey(SLOT)]: binding },
    supervision: { records: [recordOf(status)], floors: {} }
  } as unknown as ThreadFile;
}

/** A host whose thread queue applies each step to one in-memory file, the way the real queue does. */
export function hostOver(
  state: { file: ThreadFile },
  processes: ProcessTablePort
): TurnHost {
  return {
    services: {
      threads: {
        update: async (
          _scope: unknown,
          step: (file: ThreadFile) => unknown
        ) => {
          const result = (await step(state.file)) as {
            value: unknown;
            file?: ThreadFile;
          };
          // A step that returns no file leaves the stored one as it is; a returned file is a full replacement.
          state.file = { ...state.file, ...result.file } as ThreadFile;
          return { status: "done", value: result.value };
        }
      }
    },
    sessions: {
      processes,
      presence: {},
      registry: {
        heartbeat: async () => ({ decision: "renewed" })
      }
    },
    now: () => "2026-11-14T12:00:00.000Z"
  } as unknown as TurnHost;
}

export function planOf(overrides: Partial<LaunchPlan>): LaunchPlan {
  return {
    runId: RUN_ID,
    messageId: MESSAGE_ID,
    recipient: RECIPIENT,
    threadId: THREAD_ID,
    author: "claude-software-architect",
    workspaceRoot: os.tmpdir(),
    model: "gpt-6.1-sol",
    adapter: codexAppServerAdapter,
    mode: "new",
    sessionId: PENDING,
    continuation: false,
    slot: SLOT,
    generation: 1,
    ownerToken: "owner-1",
    lastCostUsd: undefined,
    lastTokenTotal: undefined,
    cursor: undefined,
    turnTimeoutMinutes: 60,
    ...overrides
  };
}

export type Harness = {
  run: Run;
  state: { file: ThreadFile };
  registry: { active: ActiveRun | undefined; removed: string[] };
  context: AppServerRunContext;
  /** The permission store of the turn, as the daemon wires it. */
  permissions: PermissionStore;
  /** Tests waiting for open requests, released by openRequestsOf as the store changes. */
  waiters: OpenWaiter[];
};

type OpenWaiter = {
  count: number;
  resolve: (open: PermissionRequestView[]) => void;
};

export type HarnessOptions = {
  scenario?: string;
  plan?: Partial<LaunchPlan>;
  binding?: Partial<SessionBinding>;
  status?: SupervisionStatus;
  executable?: string;
  resolution?: "found" | "missing";
  resolver?: CodexResolverPort;
  deadlineMs?: number;
  probe?: ProbeKind;
  trust?: string;
  missingMethod?: string;
  mcpState?: string;
};

export function harnessOf(
  t: { after(fn: () => unknown): void },
  options: HarnessOptions
): Harness {
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-exec-"));
  const run: Run = {
    scenario: options.scenario ?? "success",
    logFile: path.join(logDir, "messages.jsonl"),
    children: [],
    probe: options.probe ?? "fixture",
    trust: options.trust ?? "trusted",
    missingMethod: options.missingMethod ?? "",
    mcpState: options.mcpState ?? "connected",
    spawnArgs: []
  };
  fs.writeFileSync(run.logFile, "", "utf8");
  const state = {
    file: fileOf(bindingOf(options.binding ?? {}), options.status ?? "starting")
  };
  const registry = {
    active: undefined as ActiveRun | undefined,
    removed: [] as string[]
  };
  const deadline = options.deadlineMs ?? DEADLINE_MS;
  const waiters: OpenWaiter[] = [];
  const permissions: PermissionStore = createPermissionStore({
    now: () => Date.now(),
    changed: () => releaseWaiters(permissions, waiters)
  });
  const context: AppServerRunContext = {
    host: hostOver(state, tableOf(run)),
    scope: {
      workspace: { id: WORKSPACE_ID, rootPath: os.tmpdir() } as never,
      threadId: THREAD_ID
    },
    record: recordOf(options.status ?? "starting"),
    plan: planOf(options.plan ?? {}),
    adapter: codexAppServerAdapter,
    deadline,
    ports: fixturePorts(run),
    resolver: options.resolver ?? resolverOf(options, FAKE_APP_SERVER),
    registry: {
      add: (active) => {
        registry.active = active;
      },
      remove: (runId) => {
        registry.removed.push(runId);
      }
    },
    onDeadline: () => permissions.denyOpen(RUN_ID, DENY.timeout),
    permissions
  };
  t.after(() => {
    for (const child of run.children) child.kill();
  });
  return { run, state, registry, context, permissions, waiters };
}

/** Releases each waiter whose count of open requests is reached. A filter decides which ones, not a branch. */
function releaseWaiters(
  permissions: PermissionStore,
  waiters: OpenWaiter[]
): void {
  const open = permissions.openFor(RUN_ID);
  const reached = waiters.filter((waiter) => open.length >= waiter.count);
  const pending = waiters.filter((waiter) => open.length < waiter.count);
  waiters.splice(0, waiters.length, ...pending);
  reached.forEach((waiter) => waiter.resolve(open));
}

/**
 * Resolves with the open requests of the run once there are at least `count`. It waits on the store's own
 * changes, so no test polls. A request that is already open resolves at once.
 */
export function openRequestsOf(
  harness: Harness,
  count: number
): Promise<PermissionRequestView[]> {
  return new Promise((resolve) => {
    harness.waiters.push({ count, resolve });
    releaseWaiters(harness.permissions, harness.waiters);
  });
}

export function cardOf(state: {
  file: ThreadFile;
}): SupervisionRecord | undefined {
  const records = (
    state.file as unknown as { supervision: { records: SupervisionRecord[] } }
  ).supervision.records;
  return records.find((record) => record.messageId === MESSAGE_ID);
}

export function methodsOf(log: Message[]): string[] {
  return log
    .map((message) => String(message.method ?? ""))
    .filter((name) => name !== "");
}
