import type { ClientName } from "../core/client-identity.js";

/**
 * The identity of one MCP call. It is immutable and resolved from that call's own `_meta` and the process
 * environment. No variable kept by an earlier call can supply it.
 */
export type CallIdentity = Readonly<{
  client: ClientName;
  nativeSessionId: string;
  pid: number;
  ppid: number;
  hostId: string;
}>;

/** The facts of the MCP process that every call of it shares. */
export type ProcessFacts = { pid: number; ppid: number; hostId: string };

/**
 * The identity fields an advance carries to the daemon. A missing client or native session leaves the
 * identity unverified there, which is how a call with no identity is refused.
 */
export type IdentityFields = {
  client?: ClientName;
  nativeSessionId?: string;
  pid: number;
  ppid: number;
  hostId: string;
};

/** Reads the native session of a call; the thread of a Codex call is a UUID, in any version. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ThreadSource =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "valid"; id: string };

/**
 * Resolves one call's identity. Claude Code's session comes from the environment, which is fixed for the
 * process. Codex's thread comes from the call's `_meta.threadId`. The two sources must agree when both are
 * present. A malformed thread ID, sources that disagree, or no source at all gives no identity.
 */
export function resolveCallIdentity(
  input: ProcessFacts & { envSessionId: string | undefined; meta: unknown }
): CallIdentity | undefined {
  const thread = threadOf(input.meta);
  if (thread.kind === "invalid") return undefined;
  if (thread.kind === "absent") return claudeOrNothing(input);
  return codexOrClaude(input, thread.id);
}

function claudeOrNothing(
  input: ProcessFacts & { envSessionId: string | undefined }
): CallIdentity | undefined {
  if (input.envSessionId === undefined) return undefined;
  return identityOf("claude-code", input.envSessionId, input);
}

function codexOrClaude(
  input: ProcessFacts & { envSessionId: string | undefined },
  threadId: string
): CallIdentity | undefined {
  const env = input.envSessionId;
  if (env === undefined) return identityOf("codex", threadId, input);
  if (env.toLowerCase() !== threadId) return undefined;
  return identityOf("claude-code", env, input);
}

/** The thread of a call, when the call's `_meta` carries one. Absent `_meta` is the same as no thread. */
function threadOf(meta: unknown): ThreadSource {
  if (!isRecord(meta)) return { kind: "absent" };
  if (meta.threadId === undefined) return { kind: "absent" };
  if (typeof meta.threadId !== "string") return { kind: "invalid" };
  if (!UUID_PATTERN.test(meta.threadId)) return { kind: "invalid" };
  return { kind: "valid", id: meta.threadId.toLowerCase() };
}

function identityOf(
  client: ClientName,
  nativeSessionId: string,
  facts: ProcessFacts
): CallIdentity {
  return Object.freeze({
    client,
    nativeSessionId,
    pid: facts.pid,
    ppid: facts.ppid,
    hostId: facts.hostId
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
