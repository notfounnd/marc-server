/**
 * The remote Copy of a Codex slot, on click. The slot view decides whether the slot can copy; the native id is read
 * from the registry here, never from the request. The host answers with the exact line once it responds to an RPC.
 * Then the slot is acquired for the host's generation, and the session is opened on the host. A slot another live owner
 * holds is refused with its reason and nothing is opened. A host that refuses the open releases the slot again.
 */
import { randomUUID } from "node:crypto";
import {
  slotKey,
  type SessionBinding,
  type SlotKey
} from "../core/session-slots.js";
import { json, readBody, text } from "./http.js";
import type { AcquireResult } from "./session-registry.js";
import type { SessionRouteContext } from "./session-routes.js";
import { buildThreadSessionsView, probeFor } from "./session-views.js";
import type { WorkspaceInfo } from "../core/types.js";

type RouteMatch = RegExpExecArray;

type Acquired = Extract<AcquireResult, { decision: "acquired" }>;

export async function postCodexCopy(
  context: SessionRouteContext,
  match: RouteMatch
): Promise<void> {
  const workspace = await workspaceOf(context, decodeURIComponent(match[1]));
  if (!workspace) return;
  const threadId = decodeURIComponent(match[2]);
  const profile = profileOf(await readBody(context.request));
  if (profile === undefined) {
    return text(context.response, 400, "profile is required");
  }
  const copy = context.sessions.codexCopy;
  if (copy === undefined) {
    return json(context.response, 409, {
      status: "unavailable",
      reason: "copy_unavailable"
    });
  }
  // Before the view reads the slot: a stuck owner of a host that is not live reads as a stale one, and frees here.
  await copy.releaseStale(workspace.rootPath);
  const view = await buildThreadSessionsView(
    context.sessions,
    workspace,
    threadId
  );
  const slot = view.slots.find((candidate) => candidate.profile === profile);
  if (slot?.copyRemote === undefined) {
    return json(context.response, 409, {
      status: "blocked",
      reason: slot?.copyBlockedReason ?? "not_copyable",
      sessionReason: slot?.details.reason
    });
  }
  const key: SlotKey = { workspaceId: workspace.id, threadId, profile };
  const nativeSessionId = await nativeIdOf(context, key);
  if (nativeSessionId === undefined) {
    return json(context.response, 409, {
      status: "blocked",
      reason: "no_native_session"
    });
  }
  const answer = await copy.remote(workspace.rootPath, nativeSessionId);
  if (answer.status !== "ready") {
    return json(context.response, 409, answer);
  }
  const owned = await acquireHosted(context, workspace, key, answer.generation);
  if (owned.decision === "refused") {
    return json(context.response, 409, {
      status: "blocked",
      reason: owned.reason
    });
  }
  const opened = await copy.hostOpen(workspace.rootPath, {
    kind: "resume",
    threadId,
    nativeSessionId
  });
  if (opened.status === "refused") {
    await releaseOwner(context, key, owned);
    return json(context.response, 409, {
      status: "unavailable",
      reason: opened.reason
    });
  }
  // The native location travels with the answer, so a client starts it without resolving Codex again. It is absent only
  // when the host has no resolution, and the client then refuses.
  return json(context.response, 200, {
    status: "ready",
    text: answer.text,
    socketUrl: answer.socketUrl,
    sessionId: nativeSessionId,
    nativePath: answer.native?.nativePath,
    packageEnv: answer.native?.packageEnv
  });
}

function profileOf(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const profile = (body as { profile?: unknown }).profile;
  return typeof profile === "string" && profile.length > 0
    ? profile
    : undefined;
}

async function nativeIdOf(
  context: SessionRouteContext,
  key: SlotKey
): Promise<string | undefined> {
  const registry = await context.sessions.registry.read({
    workspaceId: key.workspaceId,
    threadId: key.threadId
  });
  if (registry.status === "invalid") return undefined;
  return registry.file.slots[slotKey(key)]?.nativeSessionId;
}

/**
 * Acquires the slot for this host's generation, through the registry's own queue step. The owner is written with the
 * generation, so the hosted session is recorded under the instance that opens it. A live owner refuses the acquire.
 */
async function acquireHosted(
  context: SessionRouteContext,
  workspace: WorkspaceInfo,
  key: SlotKey,
  hostGeneration: number
): Promise<AcquireResult> {
  const registry = await context.sessions.registry.read({
    workspaceId: key.workspaceId,
    threadId: key.threadId
  });
  if (registry.status === "invalid") {
    return { decision: "refused", reason: "registry_invalid" };
  }
  const current = registry.file.slots[slotKey(key)];
  const reused = reusableOf(
    current,
    hostGeneration,
    context.sessions.presence.hostId
  );
  if (reused !== undefined) return reused;
  const expectedGeneration = current?.generation ?? 0;
  return context.sessions.registry.acquire(
    {
      slot: key,
      expectedGeneration,
      hostId: context.sessions.presence.hostId,
      client: "codex",
      runId: randomUUID(),
      hostGeneration
    },
    probeFor(context.sessions, workspace)
  );
}

/**
 * The owner this daemon's own host already holds under the current generation. A second click reuses it, so the copy
 * reopens the session without acquiring again. Another generation or another host gets no reuse, and the acquire refuses it.
 */
function reusableOf(
  binding: SessionBinding | undefined,
  hostGeneration: number,
  hostId: string
): Acquired | undefined {
  if (binding === undefined) return undefined;
  if (binding.owner.hostGeneration !== hostGeneration) return undefined;
  if (binding.hostId !== hostId) return undefined;
  const ownerToken = binding.owner.ownerToken;
  if (ownerToken === undefined) return undefined;
  return {
    decision: "acquired",
    mode: "resume",
    nativeSessionId: binding.nativeSessionId,
    generation: binding.generation,
    ownerToken
  };
}

/** Gives back an owner the host refused to open, under the same generation and token it was granted with. */
async function releaseOwner(
  context: SessionRouteContext,
  key: SlotKey,
  owned: Acquired
): Promise<void> {
  await context.sessions.registry.release({
    slot: key,
    generation: owned.generation,
    ownerToken: owned.ownerToken
  });
}

async function workspaceOf(
  context: SessionRouteContext,
  workspaceId: string
): Promise<WorkspaceInfo | undefined> {
  const workspace = await context.store.getWorkspace(workspaceId);
  if (workspace) return workspace;
  text(context.response, 404, "Workspace not found");
  return undefined;
}
