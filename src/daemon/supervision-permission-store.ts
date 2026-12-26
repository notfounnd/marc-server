import { randomUUID } from "node:crypto";
import {
  DENY,
  PERMISSION_TIMEOUT_MS,
  summaryOf,
  type PermissionRequestView
} from "../core/supervision-permissions.js";

export type PermissionStatus = "open" | "allow" | "deny";

/** The App Server request a host approval answers, and the host and native session it came from. */
export type HostTarget = {
  workspaceKey: string;
  generation: number;
  nativeSessionId: string;
  /** The request id as a key string, so the number 1 and the string "1" stay apart. */
  nativeRequestKey: string;
};

/** One request as the daemon keeps it in memory. It is never written to a file, so a restart denies it. */
export type PermissionRecord = {
  requestId: string;
  /** The owner of the request: a run id, or the key of one host request. */
  runId: string;
  /** The host request this record answers. Undefined for a run's request. */
  host: HostTarget | undefined;
  workspaceId: string;
  threadId: string;
  toolName: string;
  summary: string;
  createdAt: string;
  expiresAt: string;
  expiresAtMs: number;
  status: PermissionStatus;
  message: string | undefined;
};

export type OpenInput = {
  runId: string;
  workspaceId: string;
  threadId: string;
  toolName: string;
  /** The tool input, bounded by summaryOf. Read only when no summary is given. */
  input?: unknown;
  /** A summary the caller has already bounded, for a request whose input is not a tool input. */
  summary?: string;
  /** The instant the request is denied, in epoch milliseconds. Default: the creation instant plus the timeout. */
  expiresAtMs?: number;
};

export type OpenHostInput = {
  host: HostTarget;
  workspaceId: string;
  threadId: string;
  toolName: string;
  /** A summary the caller has already bounded. */
  summary: string;
  /** The instant the request is denied, in epoch milliseconds. Each host request has its own deadline. */
  expiresAtMs: number;
};

/** What the MCP process reads: the status, and the deny message when the status is deny. */
export type QueryReply = { status: PermissionStatus; message?: string };

/** An open host request of a thread, as the panel shows it: a run's view plus the host target its decision names. */
export type HostPermissionView = PermissionRequestView & { host: HostTarget };

export type DecideInput = {
  workspaceId: string;
  threadId: string;
  requestId: string;
  decision: "allow" | "deny";
  /** The host request decided, when the request is a host request. Absent for a run's request. */
  host?: HostTarget;
};

export type DecideOutcome =
  | { outcome: "decided"; status: PermissionStatus }
  | { outcome: "conflict"; status: PermissionStatus }
  | { outcome: "not_found" };

export type PermissionStore = {
  open(input: OpenInput): PermissionRecord;
  /** Opens the request of one host request. Its owner is that request alone, so denying it leaves the others open. */
  openHost(input: OpenHostInput): PermissionRecord;
  query(runId: string, requestId: string): QueryReply | undefined;
  decide(input: DecideInput): DecideOutcome;
  /** Denies every open request of the run with this message. Called at the deadline and at the end of a turn. */
  denyOpen(runId: string, message: string): void;
  /** Resolves with the status once the request is no longer open, at once when it already is not. Undefined for an unknown request. */
  wait(runId: string, requestId: string): Promise<PermissionStatus | undefined>;
  /** Denies one open request of the run. A request that is not open is left as it is. */
  denyRequest(runId: string, requestId: string, message: string): void;
  /** The open requests of a run, for the panel. Nothing else of them leaves the store. */
  openFor(runId: string): PermissionRequestView[];
  /** The open host requests of a thread, for the panel. Each carries the target its decision must name. */
  openForThread(workspaceId: string, threadId: string): HostPermissionView[];
};

export type PermissionStoreDeps = {
  /** The clock, in epoch milliseconds. */
  now: () => number;
  newId?: () => string;
  timeoutMs?: number;
  /**
   * Told when a request changes, whoever changed it: created, decided by the panel, or denied at its deadline
   * or at the end of its turn. The panel refreshes on it, so the request shows without a manual refresh.
   */
  changed?: (workspaceId: string, threadId: string) => void;
  /** Runs a callback after a delay. The default is a timer that does not keep the daemon alive. */
  schedule?: (fire: () => void, ms: number) => void;
};

/** The owner key of one host request. It is unique per workspace host, generation, native session and request. */
export function hostOwnerKey(host: HostTarget): string {
  return JSON.stringify([
    "host",
    host.workspaceKey,
    host.generation,
    host.nativeSessionId,
    host.nativeRequestKey
  ]);
}

/** A decision names its owner: a host request needs its own host target, and a run's request needs none. */
function isOwnedBy(
  record: PermissionRecord,
  host: HostTarget | undefined
): boolean {
  if (host === undefined) return record.host === undefined;
  if (record.host === undefined) return false;
  return hostOwnerKey(host) === record.runId;
}

/** The panel view of one open host request of the thread, or nothing for any other record. */
function hostViewOf(
  record: PermissionRecord,
  workspaceId: string,
  threadId: string
): HostPermissionView[] {
  if (record.host === undefined) return [];
  if (record.status !== "open") return [];
  if (record.workspaceId !== workspaceId) return [];
  if (record.threadId !== threadId) return [];
  return [
    {
      requestId: record.requestId,
      toolName: record.toolName,
      summary: record.summary,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      host: record.host
    }
  ];
}

function defaultSchedule(fire: () => void, ms: number): void {
  setTimeout(fire, ms).unref();
}

/** The status and message a decision from the panel sets. A deny from the panel says the user denied it. */
const DECISION_RESULT: Record<
  "allow" | "deny",
  { status: PermissionStatus; message: string | undefined }
> = {
  allow: { status: "allow", message: undefined },
  deny: { status: "deny", message: DENY.userDenied }
};

/** The fields a record is opened with, whether it belongs to a run or to one host request. */
type RecordInput = {
  runId: string;
  host: HostTarget | undefined;
  workspaceId: string;
  threadId: string;
  toolName: string;
  summary: string;
  expiresAtMs: number;
};

export function createPermissionStore(
  deps: PermissionStoreDeps
): PermissionStore {
  const records = new Map<string, PermissionRecord>();
  const newId = deps.newId ?? (() => randomUUID());
  const timeoutMs = deps.timeoutMs ?? PERMISSION_TIMEOUT_MS;
  const announce = deps.changed ?? (() => undefined);
  const schedule = deps.schedule ?? defaultSchedule;

  /** The callbacks that wait for each request's status, keyed by the request id. */
  const waiters = new Map<string, Array<(status: PermissionStatus) => void>>();

  /** Sets the result of a request, announces the change, and wakes whoever waits for the request. */
  function closeRecord(
    record: PermissionRecord,
    result: { status: PermissionStatus; message: string | undefined }
  ): void {
    record.status = result.status;
    record.message = result.message;
    announce(record.workspaceId, record.threadId);
    const woken = waiters.get(record.requestId) ?? [];
    waiters.delete(record.requestId);
    for (const resolve of woken) resolve(result.status);
  }

  /** Settles every request whose deadline has passed. The run of an expired request is denied as a whole. */
  function sweep(): void {
    const now = deps.now();
    for (const record of records.values()) {
      if (record.status !== "open") continue;
      if (now < record.expiresAtMs) continue;
      denyRun(record.runId, DENY.timeout);
    }
  }

  /** Denies the open requests of a run, and announces each one it changes. */
  function denyRun(runId: string, message: string): void {
    for (const record of records.values()) {
      if (record.runId !== runId) continue;
      if (record.status !== "open") continue;
      closeRecord(record, { status: "deny", message });
    }
  }

  /** Stores a new open request, announces it, and arms its deadline. */
  function register(input: RecordInput, createdAtMs: number): PermissionRecord {
    const record: PermissionRecord = {
      requestId: newId(),
      runId: input.runId,
      host: input.host,
      workspaceId: input.workspaceId,
      threadId: input.threadId,
      toolName: input.toolName,
      summary: input.summary,
      createdAt: new Date(createdAtMs).toISOString(),
      expiresAt: new Date(input.expiresAtMs).toISOString(),
      expiresAtMs: input.expiresAtMs,
      status: "open",
      message: undefined
    };
    records.set(record.requestId, record);
    announce(record.workspaceId, record.threadId);
    // The deadline is settled by a timer too, so the request is denied on time when nothing else reads it.
    schedule(sweep, input.expiresAtMs - createdAtMs);
    return record;
  }

  return {
    open(input) {
      sweep();
      const createdAtMs = deps.now();
      return register(
        {
          runId: input.runId,
          host: undefined,
          workspaceId: input.workspaceId,
          threadId: input.threadId,
          toolName: input.toolName,
          summary: input.summary ?? summaryOf(input.input),
          expiresAtMs: input.expiresAtMs ?? createdAtMs + timeoutMs
        },
        createdAtMs
      );
    },
    openHost(input) {
      sweep();
      return register(
        {
          runId: hostOwnerKey(input.host),
          host: input.host,
          workspaceId: input.workspaceId,
          threadId: input.threadId,
          toolName: input.toolName,
          summary: input.summary,
          expiresAtMs: input.expiresAtMs
        },
        deps.now()
      );
    },
    query(runId, requestId) {
      sweep();
      const record = records.get(requestId);
      if (record === undefined || record.runId !== runId) return undefined;
      return { status: record.status, message: record.message };
    },
    decide(input) {
      sweep();
      const record = records.get(input.requestId);
      if (record === undefined) return { outcome: "not_found" };
      if (!isOwnedBy(record, input.host)) return { outcome: "not_found" };
      if (record.workspaceId !== input.workspaceId)
        return { outcome: "not_found" };
      if (record.threadId !== input.threadId) return { outcome: "not_found" };
      if (record.status !== "open") {
        return { outcome: "conflict", status: record.status };
      }
      const result = DECISION_RESULT[input.decision];
      closeRecord(record, result);
      return { outcome: "decided", status: result.status };
    },
    denyOpen(runId, message) {
      denyRun(runId, message);
    },
    wait(runId, requestId) {
      sweep();
      const record = records.get(requestId);
      if (record === undefined || record.runId !== runId) {
        return Promise.resolve(undefined);
      }
      if (record.status !== "open") return Promise.resolve(record.status);
      return new Promise<PermissionStatus | undefined>((resolve) => {
        const woken = waiters.get(requestId) ?? [];
        waiters.set(requestId, [...woken, (status) => resolve(status)]);
      });
    },
    denyRequest(runId, requestId, message) {
      const record = records.get(requestId);
      if (record === undefined || record.runId !== runId) return;
      if (record.status !== "open") return;
      closeRecord(record, { status: "deny", message });
    },
    openFor(runId) {
      sweep();
      return [...records.values()]
        .filter((record) => record.runId === runId && record.status === "open")
        .map((record) => ({
          requestId: record.requestId,
          toolName: record.toolName,
          summary: record.summary,
          createdAt: record.createdAt,
          expiresAt: record.expiresAt
        }));
    },
    openForThread(workspaceId, threadId) {
      sweep();
      return [...records.values()].flatMap((record) =>
        hostViewOf(record, workspaceId, threadId)
      );
    }
  };
}
