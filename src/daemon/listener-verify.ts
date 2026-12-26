import type { IdentityCheck } from "../core/waiter-identity.js";
import { delegatedCheckOf, delegationLive } from "../core/listener-identity.js";
import {
  slotKey,
  type HostedSource,
  type SessionBinding
} from "../core/session-slots.js";
import type { ReservationRecord } from "../core/activation-reservation-types.js";
import { readThreadPolicy } from "../core/activation-policy-store.js";
import {
  hostedListeningOf,
  type HostedListeningPort
} from "../core/codex-host-listening.js";
import { marcDir } from "../core/paths.js";
import type { WorkspaceInfo } from "../core/types.js";
import {
  listenersOf,
  waitHashOf,
  type ListenerDelegation
} from "./listener-file.js";
import { isEnabled, viewOf } from "./activation-views.js";
import { hostedListeningFor } from "./listener-hosted.js";
import { processesOf } from "./process-table-os.js";
import type { SessionServices } from "./session-views.js";
import type { ThreadFile } from "./thread-store.js";
import type { DelegatedVerdict, WaiterIdentity } from "./waiter-identity.js";

/** Judges a grant at its stamp or its confirm. A grant has no waiter pid, so only liveness is read. */
export type GrantCheck = (
  file: ThreadFile,
  record: ReservationRecord
) => Promise<IdentityCheck>;

export type DelegatedWaiterCall = {
  workspace: WorkspaceInfo;
  threadId: string;
  recipient: string;
  /** The wait id as the waiter sends it. Only its hash is compared with the delegations. */
  waitId: string;
  pid: number | undefined;
};

/**
 * The identity step of a delegated reservation. The wait id finds its delegation inside the queue step,
 * and the waiter's pid, the delegation and the slot are judged there. The verdict names the principal,
 * so the reservation is held for it. Without a delegation the verdict has no holder.
 */
export function delegatedWaiterIdentityOf(
  sessions: SessionServices,
  call: DelegatedWaiterCall
): WaiterIdentity {
  const hash = waitHashOf(call.waitId);
  return async (file): Promise<DelegatedVerdict> => {
    const delegation = listenersOf(file).delegations.find(
      (item) => item.waitHash === hash && item.recipient === call.recipient
    );
    const binding = bindingIn(
      file,
      call.workspace.id,
      call.threadId,
      call.recipient
    );
    const table = await processesOf(sessions.processes).list();
    const check = delegatedCheckOf("waiter", {
      pid: call.pid,
      holder: delegation?.principalSessionId ?? "",
      delegation,
      binding,
      table,
      nowMs: Date.now()
    });
    return {
      check,
      holder: delegation?.principalSessionId,
      delegated: true
    };
  };
}

/**
 * The liveness check of a delegated grant, read at its stamp or its confirm. It needs the delegation of
 * the grant's holder for the recipient, the slot's generation, and a live host. A revoked or expired
 * delegation has no record, so the grant is refused.
 */
export function grantCheckOf(
  sessions: SessionServices,
  workspace: WorkspaceInfo,
  threadId: string
): GrantCheck {
  return async (file, record) => {
    const delegation = listenersOf(file).delegations.find(
      (item) =>
        item.recipient === record.recipient &&
        item.principalSessionId === record.holder
    );
    const binding = bindingIn(file, workspace.id, threadId, record.recipient);
    const table = await processesOf(sessions.processes).list();
    return delegatedCheckOf("grant", {
      pid: undefined,
      holder: record.holder,
      delegation,
      binding,
      table,
      nowMs: Date.now()
    });
  };
}

/** The slot's binding for one recipient, read from the file of the same queue step. */
export function bindingIn(
  file: ThreadFile,
  workspaceId: string,
  threadId: string,
  recipient: string
): SessionBinding | undefined {
  return file.slots[slotKey({ workspaceId, threadId, profile: recipient })];
}

/**
 * A slot listens when its own waiter's lock is active, when a hosted Codex session listens on the daemon's own
 * channel, or when a delegated waiter of the slot is verified. The delegated part needs the thread's file; without
 * it only the own lock and the hosted channel count.
 */
export async function listeningOf(
  sessions: Pick<SessionServices, "presence" | "hosted">,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined,
  file: ThreadFile | undefined
): Promise<boolean> {
  if (!binding) return false;
  const own = await sessions.presence.listening(
    marcDir(workspace.rootPath),
    binding.threadId,
    binding.nativeSessionId
  );
  if (own) return true;
  if (await hostedListeningFor(sessions.hosted, workspace, binding))
    return true;
  if (file === undefined) return false;
  return delegatedListeningFor(
    sessions,
    workspace,
    binding.threadId,
    file,
    binding.profile
  );
}

/**
 * True only when some delegation of the slot's session is live, by the strict evidence. An older delegation of
 * the same principal and recipient cannot mask a valid one, so every candidate is judged. The judgment and the
 * sessions view both call it, so they answer from the same evidence.
 */
export async function delegatedListeningFor(
  sessions: Pick<SessionServices, "presence">,
  workspace: WorkspaceInfo,
  threadId: string,
  file: ThreadFile,
  recipient: string
): Promise<boolean> {
  const binding = bindingIn(file, workspace.id, threadId, recipient);
  if (binding === undefined) return false;
  const candidates = listenersOf(file).delegations.filter(
    (item) =>
      item.recipient === recipient &&
      item.principalSessionId === binding.nativeSessionId
  );
  for (const delegation of candidates) {
    const listens = await strictListeningOf(
      sessions,
      workspace,
      threadId,
      binding,
      delegation
    );
    if (listens) return true;
  }
  return false;
}

/**
 * One delegation's strict evidence, cheapest first: its wait hash, its generation and expiry, the host, and
 * the waiter's lock. Only then the process table is read, from the presence cache, and the host and its start
 * are judged there. A revoked or expired delegation has no record, so it never reaches this check.
 */
async function strictListeningOf(
  sessions: Pick<SessionServices, "presence">,
  workspace: WorkspaceInfo,
  threadId: string,
  binding: SessionBinding,
  delegation: ListenerDelegation
): Promise<boolean> {
  const now = sessions.presence.now();
  if (delegation.waitHash === undefined) return false;
  if (!delegationLive(delegation, binding, now)) return false;
  if (delegation.hostId !== sessions.presence.hostId) return false;
  const active = await sessions.presence.delegatedListening(
    marcDir(workspace.rootPath),
    threadId,
    delegation.waitHash
  );
  if (!active) return false;
  const check = delegatedCheckOf("grant", {
    pid: undefined,
    holder: binding.nativeSessionId,
    delegation,
    binding,
    table: await sessions.presence.hostTable(),
    nowMs: now
  });
  return check === "verified";
}

/**
 * The hosted side of a Codex session whose owner runs under this workspace's host: the host's current generation, the
 * host's own process as its record shows it, and whether the thread listens on the host's channel. A session whose owner
 * is not hosted has none, and a host that is not ready has no generation, so it reads no channel and no identity.
 */
export async function hostedSourceOf(
  sessions: Pick<SessionServices, "hosted">,
  workspace: WorkspaceInfo,
  binding: SessionBinding
): Promise<HostedSource | undefined> {
  const hosted = sessions.hosted;
  const hostGeneration = binding.owner.hostGeneration;
  if (hosted === undefined || hostGeneration === undefined) return undefined;
  const generation = hosted.generationOf(workspace.rootPath);
  if (generation === undefined) return { generation, listening: false };
  const channel = hosted.channelOf(workspace.rootPath, binding.nativeSessionId);
  const policy = await readThreadPolicy(workspace, binding.threadId);
  return {
    generation,
    identity: await identityOfHost(hosted, workspace.rootPath),
    listening: hostedListeningOf({
      linked: channel.linked,
      subscribed: channel.subscribed,
      policyEnabled: isEnabled(viewOf(policy)),
      ownerGeneration: hostGeneration,
      hostGeneration: generation
    }),
    busy: channel.busy === true
  };
}

async function identityOfHost(
  hosted: HostedListeningPort,
  workspaceRoot: string
): Promise<HostedSource["identity"]> {
  if (hosted.identityOf === undefined) return undefined;
  return hosted.identityOf(workspaceRoot);
}
