import { isRecord } from "../core/activation-rules.js";
import type {
  ActivationRoute,
  ActivationRouteContext
} from "./activation-routes.js";
import { textFieldsOf } from "./activation-route-io.js";
import { scopeOf } from "./activation-views.js";
import { listAgentProfiles } from "../core/workspace.js";
import { json, readBody } from "./http.js";
import type { ObservedIdentity } from "./presence.js";
import { processesOf } from "./process-table-os.js";
import { threadFor, type ThreadTarget } from "./route-targets.js";
import {
  armStep,
  enrollStep,
  revokeStep,
  type ListenerReply,
  type ListenerStep
} from "./listener-steps.js";
import { confirmAdoptStep } from "./listener-confirm.js";
import { bindingIn } from "./listener-verify.js";
import { hostedListenerRefusalOf } from "./listener-hosted.js";
import { policyOffReplyOf } from "./listener-policy.js";
import { turnRunningOf } from "../core/codex-queue-listening.js";
import type { SessionBinding } from "../core/session-slots.js";
import { queueListenerRefusalOf } from "./listener-queue.js";
import { listenersOf, pruneListeners } from "./listener-file.js";
import { probeFor } from "./session-views.js";
import type { ThreadFile } from "./thread-store.js";

type ListenerAction = "enroll" | "confirm" | "arm" | "revoke";
type RouteMatch = RegExpExecArray;

/** The caller of a listener call: a Codex call, whose identity is read from its own `_meta`. */
type CodexCaller = ObservedIdentity & { client: "codex" };

/** One action: the body fields it needs, and the run that persists it inside the thread's queue. */
type Spec = {
  keys: readonly string[];
  run: (
    context: ActivationRouteContext,
    target: ThreadTarget,
    caller: CodexCaller,
    body: Record<string, string>
  ) => Promise<ListenerReply>;
};

const THREAD_PREFIX = "^/api/workspaces/([^/]+)/threads/([^/]+)/activation";

/**
 * The listener routes of the F5 delegated wait. Only the daemon decides: the caller names its own identity
 * through its MCP call, and no route accepts a session id from the body. Every decision reads its facts
 * inside the thread's queue step, and a refusal writes nothing.
 */
export const LISTENER_ROUTES: ActivationRoute[] = (
  ["enroll", "confirm", "arm", "revoke"] as const
).map((action) => ({
  method: "POST",
  pattern: new RegExp(`${THREAD_PREFIX}/listeners/${action}$`),
  handle: (context, match) => listenerRoute(context, match, action)
}));

const SPECS: Record<ListenerAction, Spec> = {
  enroll: { keys: ["recipient"], run: enrollRun },
  confirm: { keys: ["enrollmentId"], run: confirmRun },
  arm: { keys: ["recipient"], run: armRun },
  revoke: { keys: ["recipient"], run: revokeRun }
};

async function listenerRoute(
  context: ActivationRouteContext,
  match: RouteMatch,
  action: ListenerAction
): Promise<void> {
  const target = await threadFor(context, match[1], match[2]);
  if (!target) return;
  const raw = await readBody(context.request);
  const body = textFieldsOf(raw, SPECS[action].keys);
  if (body === undefined) {
    return json(context.response, 400, {
      decision: "refused",
      reason: "invalid_body"
    });
  }
  const caller = codexCallerOf(isRecord(raw) ? raw.identity : undefined);
  if (caller === undefined) {
    return json(context.response, 409, {
      decision: "refused",
      reason: "not_codex"
    });
  }
  const off =
    action === "revoke"
      ? undefined
      : await policyOffReplyOf(target.workspace, target.threadId);
  const reply = off ?? (await SPECS[action].run(context, target, caller, body));
  json(context.response, reply.decision === "refused" ? 409 : 200, reply);
}

/** The caller's identity as the MCP sends it. Only a Codex call is a listener caller. */
function codexCallerOf(value: unknown): CodexCaller | undefined {
  if (!isRecord(value)) return undefined;
  if (value.client !== "codex") return undefined;
  if (typeof value.nativeSessionId !== "string") return undefined;
  if (typeof value.hostId !== "string") return undefined;
  if (!Number.isInteger(value.pid) || !Number.isInteger(value.ppid))
    return undefined;
  return {
    client: "codex",
    nativeSessionId: value.nativeSessionId,
    pid: Number(value.pid),
    ppid: Number(value.ppid),
    hostId: value.hostId
  };
}

async function enrollRun(
  context: ActivationRouteContext,
  target: ThreadTarget,
  caller: CodexCaller,
  body: Record<string, string>
): Promise<ListenerReply> {
  const host = await context.sessions.presence.resolveIdentity(caller);
  const startedAt = host.clientStartedAt;
  if (startedAt === undefined) {
    return { decision: "refused", reason: "host_start_unreadable" };
  }
  return persist(context, target, async (file) => {
    const refusal = await hostedRefusalOf(
      context,
      target,
      file,
      body.recipient
    );
    if (refusal !== undefined) return refusal;
    return enrollStep(
      file,
      {
        helperSessionId: caller.nativeSessionId,
        recipient: body.recipient,
        hostId: caller.hostId,
        hostPid: caller.ppid,
        hostStartedAt: startedAt
      },
      Date.now()
    );
  });
}

async function confirmRun(
  context: ActivationRouteContext,
  target: ThreadTarget,
  caller: CodexCaller,
  body: Record<string, string>
): Promise<ListenerReply> {
  const gate = await context.sessions.registry.prepare();
  if (gate.status === "invalid") {
    return { decision: "refused", reason: "registry_invalid" };
  }
  const principal = await context.sessions.presence.resolveIdentity(caller);
  const profiles = await listAgentProfiles(target.workspace.rootPath);
  const probe = probeFor(context.sessions, target.workspace);
  return persist(context, target, async (file) => {
    const recipient = enrollmentRecipientOf(
      file,
      body.enrollmentId,
      Date.now()
    );
    const refusal = await hostedRefusalOf(context, target, file, recipient);
    if (refusal !== undefined) return refusal;
    return confirmAdoptStep(file, {
      workspaceId: target.workspace.id,
      threadId: target.threadId,
      enrollmentId: body.enrollmentId,
      principal,
      hostId: context.sessions.presence.hostId,
      roleOf: (profile) => profiles.find((item) => item.id === profile)?.role,
      probe,
      nowMs: Date.now()
    });
  });
}

async function armRun(
  context: ActivationRouteContext,
  target: ThreadTarget,
  caller: CodexCaller,
  body: Record<string, string>
): Promise<ListenerReply> {
  return persist(context, target, async (file) => {
    const refusal = await hostedRefusalOf(
      context,
      target,
      file,
      body.recipient
    );
    if (refusal !== undefined) return refusal;
    return armStep(
      file,
      {
        helperSessionId: caller.nativeSessionId,
        recipient: body.recipient,
        ppid: caller.ppid,
        table: await processesOf(context.sessions.processes).list()
      },
      (recipient) =>
        bindingIn(file, target.workspace.id, target.threadId, recipient),
      Date.now()
    );
  });
}

async function revokeRun(
  context: ActivationRouteContext,
  target: ThreadTarget,
  caller: CodexCaller,
  body: Record<string, string>
): Promise<ListenerReply> {
  return persist(context, target, (file) =>
    revokeStep(
      file,
      { principalSessionId: caller.nativeSessionId, recipient: body.recipient },
      Date.now()
    )
  );
}

/**
 * A listener call for a recipient that already listens through the daemon is refused before any write: a hosted Codex
 * session on the App Server, or a TUI open without remote that the codex queue reaches.
 */
async function hostedRefusalOf(
  context: ActivationRouteContext,
  target: ThreadTarget,
  file: ThreadFile,
  recipient: string | undefined
): Promise<ListenerStep | undefined> {
  if (recipient === undefined) return undefined;
  const binding = bindingIn(
    file,
    target.workspace.id,
    target.threadId,
    recipient
  );
  const hosted = await hostedListenerRefusalOf(
    context.sessions.hosted,
    target.workspace,
    binding
  );
  if (hosted !== undefined) return hosted;
  const turnRunning = await daemonTurnOf(context, target, file, binding);
  return queueListenerRefusalOf(
    context.sessions.presence,
    target.workspace,
    binding,
    turnRunning
  );
}

/** Whether the daemon's own supervised turn holds the recipient's slot, read from the same probe the views read. */
async function daemonTurnOf(
  context: ActivationRouteContext,
  target: ThreadTarget,
  file: ThreadFile,
  binding: SessionBinding | undefined
): Promise<boolean> {
  if (binding === undefined) return false;
  const probe = await probeFor(
    context.sessions,
    target.workspace,
    file
  )(binding);
  return turnRunningOf(probe);
}

/** The recipient of a live enrollment, or undefined when the enrollment is absent or expired. */
function enrollmentRecipientOf(
  file: ThreadFile,
  enrollmentId: string,
  nowMs: number
): string | undefined {
  const { enrollments } = pruneListeners(listenersOf(file), nowMs);
  return enrollments.find((item) => item.enrollmentId === enrollmentId)
    ?.recipient;
}

/** Runs one listener step inside the thread's queue. A closed or unreadable state refuses without a write. */
async function persist(
  context: ActivationRouteContext,
  target: ThreadTarget,
  step: (file: ThreadFile) => ListenerStep | Promise<ListenerStep>
): Promise<ListenerReply> {
  const result = await context.activation.threads.update<ListenerReply>(
    scopeOf(target.workspace, target.threadId),
    async (file) => step(file)
  );
  if (result.status === "done") return result.value;
  const reason = result.status === "closed" ? "thread_closed" : "state_invalid";
  return { decision: "refused", reason };
}
