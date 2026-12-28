import type { ClientName } from "../core/client-identity.js";
import type { OriginWire } from "../core/client-origin-wire.js";
import type { ClientOrigin } from "./client-origin.js";

/** The `_meta` key under which an MCP client names itself, on every call. */
export const CLIENT_INFO_META_KEY = "io.modelcontextprotocol/clientInfo";

/**
 * The identity of one MCP call. It is immutable and resolved from that call's own `_meta` and the process
 * environment. No variable kept by an earlier call can supply it. A Claude Code call carries the origin of its
 * process, which the sensitive uses read again.
 */
export type CallIdentity = Readonly<{
  client: ClientName;
  nativeSessionId: string;
  pid: number;
  ppid: number;
  hostId: string;
  origin?: ClientOrigin;
}>;

/** The facts of the MCP process that every call of it shares. */
export type ProcessFacts = { pid: number; ppid: number; hostId: string };

/**
 * The identity fields an advance or an observation carries to the daemon. A missing client or native session leaves
 * the identity unverified there, which is how a call with no identity is refused. The origin is set for Claude Code
 * only, and an absent origin is the legacy format.
 */
export type IdentityFields = {
  client?: ClientName;
  nativeSessionId?: string;
  pid: number;
  ppid: number;
  hostId: string;
  origin?: OriginWire;
};

/** The identity fields of a call, without its origin reader, with the origin of this use when there is one. */
export function fieldsOf(
  call: CallIdentity,
  origin?: OriginWire
): IdentityFields {
  return {
    client: call.client,
    nativeSessionId: call.nativeSessionId,
    pid: call.pid,
    ppid: call.ppid,
    hostId: call.hostId,
    ...(origin === undefined ? {} : { origin })
  };
}

/**
 * The origin of one use of a call: read now for a Claude Code call, and absent for any other client. A call without
 * origin reader (a Codex call) sends no origin field.
 */
export async function originOfUse(
  call: CallIdentity | undefined
): Promise<OriginWire | undefined> {
  if (call === undefined || call.origin === undefined) return undefined;
  return call.origin.use();
}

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
  input: CallInput
): CallIdentity | undefined {
  const thread = threadOf(input.meta);
  if (thread.kind === "invalid") return undefined;
  if (thread.kind === "absent") return claudeOrNothing(input);
  return codexOrClaude(input, thread.id);
}

/**
 * The facts of one call. `clientName` is the client the call names in its `_meta`, when it names one: a name other
 * than `claude-code` means the call has no Claude identity, whatever the environment says.
 */
export type CallInput = ProcessFacts & {
  envSessionId: string | undefined;
  meta: unknown;
  origin?: ClientOrigin;
};

function claudeOrNothing(input: CallInput): CallIdentity | undefined {
  if (input.envSessionId === undefined) return undefined;
  if (isOtherClient(clientNameOf(input.meta))) return undefined;
  return identityOf("claude-code", input.envSessionId, input);
}

function codexOrClaude(
  input: CallInput,
  threadId: string
): CallIdentity | undefined {
  const env = input.envSessionId;
  if (env === undefined) return identityOf("codex", threadId, input);
  if (env.toLowerCase() !== threadId) return undefined;
  if (isOtherClient(clientNameOf(input.meta)))
    return identityOf("codex", threadId, input);
  return identityOf("claude-code", env, input);
}

/** The client name a call declares in its `_meta`, or undefined when it declares none. */
export function clientNameOf(meta: unknown): string | undefined {
  if (!isRecord(meta)) return undefined;
  const info = meta[CLIENT_INFO_META_KEY];
  if (!isRecord(info) || typeof info.name !== "string") return undefined;
  return info.name;
}

/** True when the call names a client other than Claude Code. A call that names none is not other. */
export function isOtherClient(clientName: string | undefined): boolean {
  return clientName !== undefined && clientName !== "claude-code";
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
  input: CallInput
): CallIdentity {
  const origin = client === "claude-code" ? input.origin : undefined;
  return Object.freeze({
    client,
    nativeSessionId,
    pid: input.pid,
    ppid: input.ppid,
    hostId: input.hostId,
    ...(origin === undefined ? {} : { origin })
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
