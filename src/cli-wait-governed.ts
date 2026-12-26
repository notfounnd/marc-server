import fs from "node:fs";
import path from "node:path";
import { reservationKey } from "./core/activation-reservation-records.js";
import type {
  PortCheck,
  PortFailure,
  PortReplies,
  ReservationDecision,
  ReservationPort,
  ReservationReply
} from "./core/thread-wait.js";
import { connectDaemon, productionDaemonFiles } from "./cli-open-discovery.js";
import { OpenError } from "./cli-open-output.js";
import { createDaemonClient, type DaemonAccess } from "./cli-open-session.js";

/**
 * The inputs of the governed port. The data directory and the daemon URL follow `marc open`:
 * the flag, then the environment, then the workspace's .marc-daemon when it exists.
 */
export type GovernedConfig = {
  workspaceRoot: string;
  workspaceId: string;
  threadId: string;
  mention: string;
  holder: string | undefined;
  /** A delegated wait's id. It replaces the holder: the daemon names the holder from the delegation. */
  waitId?: string;
  runId: string;
  /** The waiter's own pid, sent with each reservation. Defaults to this process, which is the waiter. */
  pid?: number;
  dataDir: string | undefined;
  daemonUrl: string | undefined;
  env: NodeJS.ProcessEnv;
  /** The transport of every daemon call. Absent means the global fetch; tests inject their own. */
  fetcher?: typeof fetch;
};

type Connected = { access?: DaemonAccess };

type ReplyBody = {
  decision: ReservationDecision;
  stage: string;
  cycle?: number;
  reason?: string;
};

type Sent = { ok: true; body: unknown } | PortFailure;

/** The HTTP status of the last answer of a probe, so a probe failure can tell a 5xx from a 4xx. */
type Seen = { status?: number };

/** One daemon request takes at most this long. A longer request is a transient failure. */
const DAEMON_REQUEST_TIMEOUT_MS = 5_000;
const DECISIONS: readonly string[] = ["granted", "held", "refused"];

/**
 * Which probe failures are transient, keyed by the reason the discovery reports. A daemon that answers
 * with a 5xx is transient, and a 4xx is not. A refused token is final. A missing token, and a state file
 * that cannot be read, are what a restarting daemon shows while it rewrites its state file, so they are
 * transient too, and a transient failure before the first answer is retried within the daemon window as well.
 * A reason that is not listed is final, which keeps today's behavior.
 */
const PROBE_TRANSIENCE: Partial<Record<string, (seen: Seen) => boolean>> = {
  daemon_unreachable: () => true,
  daemon_error: (seen) => (seen.status ?? 0) >= 500,
  daemon_state_unreadable: () => true,
  token_missing: () => true,
  token_rejected: () => false
};

/** The daemon port of a governed wait. Every failure is a value, so the loop never throws on it. */
export function createGovernedPort(config: GovernedConfig): ReservationPort {
  const connected: Connected = {};
  return {
    check: () => probe(config, connected),
    reserve: (messageIds) => reserveAll(config, connected, messageIds)
  };
}

/**
 * Probes the daemon on every governed tick. The access of this tick is the only one a reservation may use:
 * the probe clears it first, so a failed probe leaves none, and a restarted daemon's new token is read here.
 */
async function probe(
  config: GovernedConfig,
  connected: Connected
): Promise<PortCheck> {
  connected.access = undefined;
  if (authorityOf(config) === undefined) {
    return failure("error", "session_required");
  }
  const seen: Seen = {};
  const captured: Connected = {};
  try {
    await connectDaemon(
      {
        explicitUrl:
          config.daemonUrl ?? (config.env.MARC_DAEMON_URL || undefined),
        dataDir: dataDirOf(config),
        env: config.env
      },
      productionDaemonFiles,
      (access) => {
        captured.access = access;
        return createDaemonClient(
          access,
          timedFetcher(fetcherOf(config), seen)
        );
      }
    );
  } catch (error) {
    return probeFailure(error, seen);
  }
  connected.access = captured.access;
  return { ok: true };
}

function probeFailure(error: unknown, seen: Seen): PortFailure {
  const reason = reasonOf(error);
  const transient = PROBE_TRANSIENCE[reason]?.(seen) === true;
  return failure("daemon_unavailable", reason, transient);
}

/**
 * Reserves the mentions of this tick with the access of this tick's probe. The loop never reserves without
 * a successful check in the same tick, so a missing access only means that no probe has answered yet: the
 * failure is transient and the next tick probes again.
 */
async function reserveAll(
  config: GovernedConfig,
  connected: Connected,
  messageIds: readonly string[]
): Promise<PortReplies> {
  const authority = authorityOf(config);
  if (authority === undefined) return failure("error", "session_required");
  const access = connected.access;
  if (access === undefined) {
    return failure("daemon_unavailable", "daemon_not_probed", true);
  }
  const replies: ReservationReply[] = [];
  for (const messageId of messageIds) {
    const reply = await reserveOne(config, access, authority, messageId);
    if (!reply.ok) return reply;
    replies.push(reply.value);
  }
  return { ok: true, replies };
}

type ReplyResult = { ok: true; value: ReservationReply } | PortFailure;

/**
 * The authority a reservation carries: the wait id of a delegated wait, or else the session of a manual
 * governed wait. The wait id is sent to the daemon only; it is never printed.
 */
function authorityOf(
  config: GovernedConfig
): Record<string, string> | undefined {
  if (config.waitId !== undefined) return { waitId: config.waitId };
  if (config.holder !== undefined) return { holder: config.holder };
  return undefined;
}

async function reserveOne(
  config: GovernedConfig,
  access: DaemonAccess,
  authority: Record<string, string>,
  messageId: string
): Promise<ReplyResult> {
  const sent = await send(
    timedFetcher(fetcherOf(config), {}),
    access,
    reservationsPath(config),
    {
      messageId,
      recipient: config.mention,
      runId: config.runId,
      pid: config.pid ?? process.pid,
      ...authority
    }
  );
  if (!sent.ok) return sent;
  if (!isReplyBody(sent.body)) {
    return failure("daemon_unavailable", "reservation_reply_invalid", true);
  }
  return {
    ok: true,
    value: {
      messageId,
      decision: sent.body.decision,
      stage: sent.body.stage,
      cycle: sent.body.cycle,
      reason: sent.body.reason,
      reservation: reservationKey({ messageId, recipient: config.mention })
    }
  };
}

/**
 * One reservation request. A 5xx, a timeout, a dropped connection and an unreadable body are transient. A
 * 401, a 403, a 400, a 404 and any other 4xx are final: the daemon answered, so repeating the same request
 * would get the same answer, and a wait that retried them would only delay the exit and hide the fault.
 */
async function send(
  fetcher: typeof fetch,
  access: DaemonAccess,
  pathname: string,
  body: unknown
): Promise<Sent> {
  try {
    const response = await fetcher(new URL(pathname, access.baseUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${access.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });
    if (response.status >= 500) {
      return failure(
        "daemon_unavailable",
        `reservation_http_${response.status}`,
        true
      );
    }
    if (response.status !== 200) {
      return failure(
        "daemon_unavailable",
        `reservation_http_${response.status}`
      );
    }
    return { ok: true, body: await response.json() };
  } catch {
    return failure("daemon_unavailable", "daemon_request_failed", true);
  }
}

/** The transport with the request timeout. It also keeps the status of the last answer in `seen`. */
function timedFetcher(fetcher: typeof fetch, seen: Seen): typeof fetch {
  return async (input, init) => {
    const response = await fetcher(input, {
      ...init,
      signal: AbortSignal.timeout(DAEMON_REQUEST_TIMEOUT_MS)
    });
    seen.status = response.status;
    return response;
  };
}

function fetcherOf(config: GovernedConfig): typeof fetch {
  return config.fetcher ?? fetch;
}

function reservationsPath(config: GovernedConfig): string {
  const workspace = encodeURIComponent(config.workspaceId);
  const thread = encodeURIComponent(config.threadId);
  return `/api/workspaces/${workspace}/threads/${thread}/activation/reservations`;
}

function isReplyBody(value: unknown): value is ReplyBody {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    DECISIONS.includes(String(record.decision)) &&
    typeof record.stage === "string"
  );
}

function dataDirOf(config: GovernedConfig): string {
  const explicit = config.dataDir ?? config.env.MARC_DAEMON_DIR;
  if (explicit !== undefined) return path.resolve(explicit);
  return path.resolve(workspaceDataDir(config.workspaceRoot));
}

/** The workspace's own .marc-daemon when it exists, else the same name in the current directory. */
function workspaceDataDir(workspaceRoot: string): string {
  const candidate = path.join(workspaceRoot, ".marc-daemon");
  if (fs.statSync(candidate, { throwIfNoEntry: false })?.isDirectory()) {
    return candidate;
  }
  return ".marc-daemon";
}

function reasonOf(error: unknown): string {
  if (error instanceof OpenError) return error.reason;
  return "daemon_unavailable";
}

function failure(
  status: PortFailure["status"],
  reason: string,
  transient = false
): PortFailure {
  if (!transient) return { ok: false, status, reason };
  return { ok: false, status, reason, transient: true };
}
