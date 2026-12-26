import { handoffsOf } from "../core/activation-handoff.js";
import type { ProcessRow, ProcessTableRead } from "../core/process-table.js";
import {
  deriveSlotState,
  isFreeState,
  type CodexLeaseSource,
  type PresenceSources,
  type SessionBinding,
  type SlotState
} from "../core/session-slots.js";
import type { DaemonLease, WorkspaceInfo } from "../core/types.js";
import { delegatedListeningFor, hostedSourceOf } from "./listener-verify.js";
import type { ObservedIdentity, ResolvedIdentity } from "./presence.js";
import type { ThreadFile } from "./thread-store.js";
import type { SessionServices } from "./session-views.js";

/**
 * The derived state of a slot. A Codex slot that the first reading leaves free is read again against the host's resume
 * processes, so the command lines are listed only when the slot would otherwise be free. Other slots keep the first
 * reading, which is the whole reading for them.
 */
export async function deriveStateOf(
  services: Pick<SessionServices, "presence">,
  binding: SessionBinding | undefined,
  sources: PresenceSources
): Promise<SlotState> {
  const now = services.presence.now();
  const first = deriveSlotState(binding, sources, now);
  if (!isFreeState(first.state)) return first;
  if (binding?.client !== "codex") return first;
  const codexProcesses = await services.presence.codexProcesses();
  return deriveSlotState(binding, { ...sources, codexProcesses }, now);
}

/**
 * The Codex side of a slot's presence sources: the host table, its identified leases, its hosted side and a verified
 * delegated listener. The slot's own wait lock is not among them, because it names no owner instance.
 */
export async function codexSourcesOf(
  services: SessionServices,
  workspace: WorkspaceInfo,
  binding: SessionBinding,
  file: ThreadFile | undefined,
  base: Pick<PresenceSources, "hostId" | "agents" | "mcpLeases">
): Promise<PresenceSources> {
  const hostTable = await services.presence.hostTable();
  const hosted = await hostedSourceOf(services, workspace, binding);
  const delegatedVerified = await delegatedVerifiedOf(
    services,
    workspace,
    binding,
    file
  );
  return {
    ...base,
    listening: hosted?.listening === true || delegatedVerified,
    hostTable,
    codexLeases: codexLeaseSources(
      services.leases.values(),
      workspace.id,
      hostTable
    ),
    hosted,
    delegatedVerified,
    handoffs: handoffsOf(file?.handoffs),
    ...hostEndpointOf(services, workspace)
  };
}
/** This workspace host's client URL, when the hosted port names one. Absent keeps the reasons of other hosts. */
function hostEndpointOf(
  services: SessionServices,
  workspace: WorkspaceInfo
): { hostEndpoint?: string } {
  const endpoint = services.hosted?.endpointOf?.(workspace.rootPath);
  return endpoint === undefined ? {} : { hostEndpoint: endpoint };
}

async function delegatedVerifiedOf(
  services: SessionServices,
  workspace: WorkspaceInfo,
  binding: SessionBinding,
  file: ThreadFile | undefined
): Promise<boolean> {
  if (file === undefined) return false;
  return delegatedListeningFor(
    services,
    workspace,
    binding.threadId,
    file,
    binding.profile
  );
}

/**
 * Resolves a Codex identity. The host is the MCP process's parent, and its start instant comes from the
 * operating system's table. Without a readable start the identity stays unverified, as the Claude Code
 * identity does without its listing.
 */
export function resolveCodexIdentity(
  table: ProcessTableRead,
  identity: ObservedIdentity
): ResolvedIdentity {
  const base: ResolvedIdentity = {
    client: "codex",
    nativeSessionId: identity.nativeSessionId,
    clientPid: identity.ppid,
    hostId: identity.hostId
  };
  const host = hostRowOf(table, identity.ppid);
  if (host?.startedAt === undefined) return base;
  return { ...base, clientStartedAt: host.startedAt };
}

/**
 * The identified Codex leases of a workspace, fresh or expired, so a slot can tell a lapsed lease from none. Each lease
 * is stamped with the start instant of its host process in the table, so the host instance that identified it is known.
 */
export function codexLeaseSources(
  leases: Iterable<DaemonLease>,
  workspaceId: string,
  table?: ProcessTableRead
): CodexLeaseSource[] {
  const sources: CodexLeaseSource[] = [];
  for (const lease of leases) {
    const source = codexSourceOf(lease, workspaceId, table);
    if (source !== undefined) sources.push(source);
  }
  return sources;
}

function codexSourceOf(
  lease: DaemonLease,
  workspaceId: string,
  table: ProcessTableRead | undefined
): CodexLeaseSource | undefined {
  if (lease.workspaceId !== workspaceId || lease.client !== "codex") {
    return undefined;
  }
  if (lease.nativeSessionId === undefined) return undefined;
  if (lease.hostId === undefined || lease.ppid === undefined) return undefined;
  const expiresAt = Date.parse(lease.expiresAt);
  if (Number.isNaN(expiresAt)) return undefined;
  const hostStartedAt = startOfHost(table, lease.ppid);
  return {
    nativeSessionId: lease.nativeSessionId,
    hostPid: lease.ppid,
    hostId: lease.hostId,
    expiresAt,
    ...(hostStartedAt === undefined ? {} : { hostStartedAt })
  };
}

function startOfHost(
  table: ProcessTableRead | undefined,
  pid: number
): number | undefined {
  if (table === undefined || table.status !== "available") return undefined;
  return table.rows.find((row) => row.pid === pid)?.startedAt;
}

function hostRowOf(
  table: ProcessTableRead,
  pid: number
): ProcessRow | undefined {
  if (table.status !== "available") return undefined;
  return table.rows.find((row) => row.pid === pid);
}
