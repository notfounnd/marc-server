/**
 * Whether a hosted Codex session listens, judged by the daemon's own channel and subscription, never by a lease. The
 * owner must run under the host's current generation, and the thread's activation policy must be on. Without a ready
 * host, a link, a subscription or a matching generation the answer is false, so the card rule keeps its current verdict.
 */
import { readThreadPolicy } from "../core/activation-policy-store.js";
import {
  hostedListeningOf,
  type HostedListeningPort
} from "../core/codex-host-listening.js";
import type { SessionBinding } from "../core/session-slots.js";
import type { WorkspaceInfo } from "../core/types.js";
import { isEnabled, viewOf } from "./activation-views.js";
import type { ListenerStep } from "./listener-steps.js";

/** The reason and the next step that a listener call for a hosted Codex session gets. */
export const HOSTED_LISTENING_REASON = "hosted_listening";
export const HOSTED_LISTENING_NEXT =
  "This session already listens through the mARC daemon's Codex host, so its mentions reach it without a listener. Do not enroll, confirm or arm a wait for it.";

export async function hostedListeningFor(
  hosted: HostedListeningPort | undefined,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined
): Promise<boolean> {
  if (hosted === undefined || binding === undefined) return false;
  if (binding.client !== "codex") return false;
  const hostGeneration = hosted.generationOf(workspace.rootPath);
  if (hostGeneration === undefined) return false;
  const channel = hosted.channelOf(workspace.rootPath, binding.nativeSessionId);
  const policyEnabled = isEnabled(
    viewOf(await readThreadPolicy(workspace, binding.threadId))
  );
  return hostedListeningOf({
    linked: channel.linked,
    subscribed: channel.subscribed,
    policyEnabled,
    ownerGeneration: binding.owner.hostGeneration,
    hostGeneration
  });
}

/**
 * The refusal of a listener call whose recipient is a hosted Codex session that already listens. Its step carries no
 * file, so nothing is written. Undefined lets the call go on.
 */
export async function hostedListenerRefusalOf(
  hosted: HostedListeningPort | undefined,
  workspace: WorkspaceInfo,
  binding: SessionBinding | undefined
): Promise<ListenerStep | undefined> {
  const listens = await hostedListeningFor(hosted, workspace, binding);
  if (!listens) return undefined;
  return {
    value: {
      decision: "refused",
      reason: HOSTED_LISTENING_REASON,
      next: HOSTED_LISTENING_NEXT
    }
  };
}
