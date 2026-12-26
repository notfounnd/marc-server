/**
 * The readiness gate of the mARC MCP server. mARC starts no model turn, neither a turn of its own nor a queued message to
 * a hosted session, until the server is connected in that thread. The App Server reports it in two places: the
 * `mcpServer/startupStatus/updated` notification, where `ready` is the positive answer, and the `mcpServerStatus/list`
 * request, where `runtimeStatus: connected` with no `toolsError` is the positive answer. A null, missing or foreign answer
 * never releases. The gate covers only the turns that mARC starts; a turn that a human starts in the TUI does not pass it.
 */
import { RpcError } from "./codex-app-server-client.js";
import { sanitizeDiagnostic } from "./codex-diagnostic-text.js";
import { MARC_MCP_SERVER_NAME } from "../core/supervision-permissions.js";

/**
 * The longest wait for a server that is still starting: three minutes, because a cold start with many MCP servers can
 * pass one minute. A failed or refused state never waits. A wait never runs past the deadline it is given.
 */
export const MCP_READY_WAIT_MS = 3 * 60_000;

/** The longest pause between two reads of a wait. A startup notification ends a pause earlier. */
export const MCP_POLL_MS = 1000;

export const STARTUP_METHOD = "mcpServer/startupStatus/updated";
const LIST_METHOD = "mcpServerStatus/list";
const METHOD_NOT_FOUND_CODE = -32601;
const WATCH_LIMIT = 256;
const RUNTIME_REFUSALS: ReadonlySet<string> = new Set([
  "failed",
  "cancelled",
  "disabled",
  "authenticationRequired"
]);
const STARTUP_STATES = new Map<unknown, StartupState>([
  ["starting", "pending"],
  ["ready", "ready"],
  ["failed", "failed"],
  ["cancelled", "cancelled"]
]);

export type StartupState = "pending" | "ready" | "failed" | "cancelled";

export type ReadinessOutcome = "required_mcp_failed" | "capability_missing";

/**
 * A refusal of the gate. Its message is a fixed, sanitized detail: no raw server text reaches the card. The diagnostic
 * is the sanitized text the App Server gave with the refusal, for the daemon log only.
 */
export class ReadinessRefusal extends Error {
  readonly outcome: ReadinessOutcome;
  readonly diagnostic: string | undefined;

  constructor(outcome: ReadinessOutcome, detail: string, diagnostic?: string) {
    super(detail);
    this.name = "ReadinessRefusal";
    this.outcome = outcome;
    this.diagnostic = diagnostic;
  }
}

export type ReadinessRequest = (
  method: string,
  params: unknown
) => Promise<unknown>;

/**
 * The startup notifications seen for the server, by thread. Each one carries a sequence number, so a gate reads only the
 * ones that came after its own mark. A notification with no threadId, or for another server, is ignored.
 */
export interface ReadinessWatch {
  observe(method: string, params: unknown): void;
  mark(): number;
  startupOf(threadId: string, since: number): StartupState | undefined;
  /** The error and failure texts of the startup notification that startupOf reads, joined, when it gave any. */
  startupErrorOf(threadId: string, since: number): string | undefined;
  waitChange(
    threadId: string,
    windowMs: number,
    signal?: AbortSignal
  ): Promise<void>;
}

interface Seen {
  state: StartupState;
  seq: number;
  error: string | undefined;
}

export function createReadinessWatch(): ReadinessWatch {
  const seen = new Map<string, Seen>();
  const waiters = new Map<string, Set<() => void>>();
  let seq = 0;

  function remember(
    threadId: string,
    state: StartupState,
    error: string | undefined
  ): void {
    seq += 1;
    seen.delete(threadId);
    seen.set(threadId, { state, seq, error });
    const oldest = seen.keys().next().value;
    if (seen.size > WATCH_LIMIT && oldest !== undefined) seen.delete(oldest);
  }

  function waitersOf(threadId: string): Set<() => void> {
    const listeners = waiters.get(threadId) ?? new Set<() => void>();
    waiters.set(threadId, listeners);
    return listeners;
  }

  function observe(method: string, params: unknown): void {
    if (method !== STARTUP_METHOD) return;
    const payload = recordOf(params);
    const threadId = textOf(payload?.threadId);
    if (threadId === undefined || payload?.name !== MARC_MCP_SERVER_NAME)
      return;
    const state = STARTUP_STATES.get(payload?.status);
    if (state === undefined) return;
    remember(threadId, state, startupTextOf(payload));
    for (const wake of [...waitersOf(threadId)]) wake();
  }

  function waitChange(
    threadId: string,
    windowMs: number,
    signal?: AbortSignal
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (windowMs <= 0 || signal?.aborted === true) return resolve();
      const listeners = waitersOf(threadId);
      const timer = setTimeout(() => done(), windowMs);
      const done = (): void => {
        clearTimeout(timer);
        listeners.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      listeners.add(done);
      signal?.addEventListener("abort", done);
    });
  }

  return {
    observe,
    mark: () => seq,
    startupOf(threadId, since) {
      const entry = seen.get(threadId);
      return entry !== undefined && entry.seq > since ? entry.state : undefined;
    },
    startupErrorOf(threadId, since) {
      const entry = seen.get(threadId);
      return entry !== undefined && entry.seq > since ? entry.error : undefined;
    },
    waitChange
  };
}

/** The turn's deadline and its clock. Without one, a wait lasts at most the default window from now. */
export interface ReadinessClock {
  deadlineAt: number;
  now: () => number;
}

export function clockOf(clock?: ReadinessClock): ReadinessClock {
  return (
    clock ?? {
      deadlineAt: Date.now() + MCP_READY_WAIT_MS,
      now: () => Date.now()
    }
  );
}

/** The host confirms the mARC server in a thread before it queues a message. The list is read first, so each delivery confirms it again. */
export function confirmBeforeDelivery(
  watch: ReadinessWatch,
  client: { request(method: string, params: unknown): Promise<unknown> },
  threadId: string
): Promise<void> {
  return awaitMarcReady({
    request: (method, params) => client.request(method, params),
    watch,
    threadId,
    since: watch.mark(),
    ...clockOf()
  });
}

/** The refusal reason of a readiness check, or undefined for any other error. */
export function refusalReasonOf(error: unknown): string | undefined {
  return error instanceof ReadinessRefusal ? error.outcome : undefined;
}

export interface ReadinessInput {
  request: ReadinessRequest;
  watch: ReadinessWatch;
  threadId: string;
  /** The watch mark taken before this gate. Only startup notifications after it count. */
  since: number;
  /** The turn's own deadline, on the same clock as `now`. The wait never runs past it. */
  deadlineAt: number;
  now: () => number;
  /** Aborted when the turn ends for any reason, so a wait does not outlive it. */
  signal?: AbortSignal;
  /** The longest pause between two reads. Defaults to MCP_POLL_MS; a test may inject a shorter one. */
  pollMs?: number;
}

type Verdict =
  | { state: "ready" }
  | { state: "pending" }
  | { state: "refused"; detail: string; diagnostic?: string };

const READY: Verdict = { state: "ready" };
const PENDING: Verdict = { state: "pending" };

/**
 * Resolves when the mARC server is connected in the thread, and throws a ReadinessRefusal otherwise. Each round reads the
 * startup notifications first and then the list, so a host that gets no notification of a thread still sees it. A round
 * that stays pending waits for the next notification of the thread or for one poll, whichever comes first. The wait ends
 * at the earlier of the default window and the turn's deadline, after one more read; an ended turn stops it at once.
 * The list method missing is a capability refusal, and no answer ever releases.
 */
export async function awaitMarcReady(input: ReadinessInput): Promise<void> {
  const end = Math.min(input.deadlineAt, input.now() + MCP_READY_WAIT_MS);
  for (;;) {
    if (input.signal?.aborted === true) {
      throw new ReadinessRefusal(
        "required_mcp_failed",
        "the turn ended before mcp-marc was ready"
      );
    }
    const verdict = await readOnce(input);
    if (verdict.state !== "pending") return conclude(verdict);
    const remaining = end - input.now();
    if (remaining <= 0) {
      throw new ReadinessRefusal(
        "required_mcp_failed",
        "mcp-marc did not become ready before the wait ended"
      );
    }
    const pause = Math.min(input.pollMs ?? MCP_POLL_MS, remaining);
    await input.watch.waitChange(input.threadId, pause, input.signal);
  }
}

/**
 * One read of the readiness: the startup notifications of the thread first, then the list. Both are read in every round,
 * so a catalog the list refuses stays refused even when a notification says ready. A refusal of either read wins; a ready
 * answer of either one releases; only pending answers of both keep the wait.
 */
async function readOnce(input: ReadinessInput): Promise<Verdict> {
  const streamed = verdictOfStartup(
    input.watch.startupOf(input.threadId, input.since),
    input.watch.startupErrorOf(input.threadId, input.since)
  );
  const listed = await readListed(input);
  if (listed.state === "refused") {
    return refused(listed.detail, diagnosticsOf([listed, streamed]));
  }
  if (streamed.state === "refused") return streamed;
  if (streamed.state === "ready" || listed.state === "ready") return READY;
  return PENDING;
}

/** A ready verdict returns. A refused one throws its refusal. A pending one never reaches this function. */
function conclude(verdict: Verdict): void {
  if (verdict.state !== "refused") return;
  throw new ReadinessRefusal(
    "required_mcp_failed",
    verdict.detail,
    verdict.diagnostic
  );
}

async function readListed(input: ReadinessInput): Promise<Verdict> {
  let response: unknown;
  try {
    response = await input.request(LIST_METHOD, {
      threadId: input.threadId,
      serverName: MARC_MCP_SERVER_NAME
    });
  } catch (error) {
    return verdictOfError(error);
  }
  return verdictOfEntry(entryOf(response));
}

function verdictOfError(error: unknown): Verdict {
  if (error instanceof RpcError && error.code === METHOD_NOT_FOUND_CODE) {
    throw new ReadinessRefusal(
      "capability_missing",
      "the App Server has no MCP status list"
    );
  }
  return PENDING;
}

/** The list answers either as an array or as an object with a data array; both are read, and a missing entry is pending. */
function entryOf(response: unknown): Record<string, unknown> | undefined {
  const entries: unknown = Array.isArray(response)
    ? response
    : recordOf(response)?.data;
  if (!Array.isArray(entries)) return undefined;
  return entries
    .map(recordOf)
    .find((entry) => entry?.name === MARC_MCP_SERVER_NAME);
}

/**
 * The runtime decides first. While the server starts, the catalog may report an error that discovery raises before the
 * connection exists, so a starting, absent or unknown runtime stays pending even with a toolsError.
 */
function verdictOfEntry(entry: Record<string, unknown> | undefined): Verdict {
  if (entry === undefined) return PENDING;
  const runtime = textOf(entry.runtimeStatus);
  if (runtime === "connected" && textOf(entry.toolsError) === undefined) {
    return READY;
  }
  if (runtime === "connected") {
    return refused(
      "mcp-marc tool catalog is unavailable",
      diagnosticOf(textOf(entry.toolsError))
    );
  }
  if (runtime !== undefined && RUNTIME_REFUSALS.has(runtime)) {
    return refused(`mcp-marc runtime is ${runtime}`);
  }
  return PENDING;
}

function verdictOfStartup(
  state: StartupState | undefined,
  error: string | undefined
): Verdict {
  if (state === "ready") return READY;
  if (state === "failed" || state === "cancelled") {
    return refused(`mcp-marc startup is ${state}`, diagnosticOf(error));
  }
  return PENDING;
}

function refused(detail: string, diagnostic?: string): Verdict {
  return { state: "refused", detail, diagnostic };
}

/** The sanitized text of a refusal's diagnostic, or undefined when the App Server gave none. */
function diagnosticOf(text: string | undefined): string | undefined {
  return text === undefined ? undefined : sanitizeDiagnostic(text);
}

/** The diagnostics of the refusals among the verdicts, joined, so a refusal keeps every text it was given. */
function diagnosticsOf(verdicts: readonly Verdict[]): string | undefined {
  const texts = verdicts.flatMap((verdict) =>
    verdict.state === "refused" && verdict.diagnostic !== undefined
      ? [verdict.diagnostic]
      : []
  );
  return texts.length === 0 ? undefined : texts.join("; ");
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** The text of a startup notification: its error and its failureReason, joined with "; " when both are text. */
function startupTextOf(
  payload: Record<string, unknown> | undefined
): string | undefined {
  const texts = [textOf(payload?.error), textOf(payload?.failureReason)].filter(
    (text): text is string => text !== undefined
  );
  return texts.length === 0 ? undefined : texts.join("; ");
}
