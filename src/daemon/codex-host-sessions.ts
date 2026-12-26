/**
 * Opens a thread on a workspace host. Every open passes the trust gate first, the same `config/read` gate a turn uses,
 * and a refusal sends neither `thread/start` nor `thread/resume`. The approval policy, the reviewer and the sandbox are
 * the turns' fixed values: the host never takes a user setting for them.
 */
import type { AppServerClient } from "./codex-app-server-client.js";
import { readWorkspaceTrust, refusalOf } from "./codex-app-server-trust.js";
import {
  APPROVAL_POLICY,
  APPROVALS_REVIEWER
} from "./codex-app-server-turn.js";
import { readRecord, readString } from "./codex-app-server-types.js";
import type { ProjectScope } from "../core/codex-trust.js";

/**
 * A thread to open: a new one with its model, or an existing one by its Codex native id. Both carry the mARC thread
 * id, which the record keeps beside the native id so a new generation can claim the slot again.
 */
export type HostOpen =
  | { kind: "start"; threadId: string; model: string; reasoningEffort: string }
  | { kind: "resume"; threadId: string; nativeSessionId: string };

export type HostOpenAnswer =
  | { status: "opened"; threadId: string; nativeSessionId: string }
  | { status: "refused"; reason: string };

/** The workspace's sandbox on a host. A hosted session never runs in another sandbox. */
const HOST_SANDBOX = "workspace-write";

/** Opens one thread on a link: the trust gate, then the open itself. A refusal names its outcome. */
export async function openThread(
  client: AppServerClient,
  scope: ProjectScope,
  open: HostOpen
): Promise<HostOpenAnswer> {
  const refusal = await trustRefusal(client, scope);
  if (refusal !== undefined) return { status: "refused", reason: refusal };
  return sendOpen(client, scope.cwd, open);
}

async function trustRefusal(
  client: AppServerClient,
  scope: ProjectScope
): Promise<string | undefined> {
  try {
    const decision = await readWorkspaceTrust(client, scope);
    return refusalOf(decision)?.outcome;
  } catch {
    return "trust_unreadable";
  }
}

async function sendOpen(
  client: AppServerClient,
  cwd: string,
  open: HostOpen
): Promise<HostOpenAnswer> {
  const { method, params } = requestOf(cwd, open);
  try {
    const answer = await client.request(method, params);
    return openedOf(answer, open);
  } catch {
    return { status: "refused", reason: "open_failed" };
  }
}

function openedOf(answer: unknown, open: HostOpen): HostOpenAnswer {
  if (open.kind === "resume")
    return {
      status: "opened",
      threadId: open.threadId,
      nativeSessionId: open.nativeSessionId
    };
  const nativeSessionId = readString(
    readRecord(readRecord(answer)?.thread)?.id
  );
  if (nativeSessionId === undefined)
    return { status: "refused", reason: "thread_id_missing" };
  return { status: "opened", threadId: open.threadId, nativeSessionId };
}

function requestOf(
  cwd: string,
  open: HostOpen
): { method: string; params: Record<string, unknown> } {
  const shared = {
    cwd,
    approvalPolicy: APPROVAL_POLICY,
    approvalsReviewer: APPROVALS_REVIEWER,
    sandbox: HOST_SANDBOX
  };
  if (open.kind === "resume") {
    return {
      method: "thread/resume",
      params: { threadId: open.nativeSessionId, ...shared }
    };
  }
  return {
    method: "thread/start",
    params: {
      ...shared,
      model: open.model,
      config: { model_reasoning_effort: open.reasoningEffort }
    }
  };
}
