import { readThreadPolicy } from "../core/activation-policy-store.js";
import { policyOnOf } from "../core/activation-policy.js";
import type { WorkspaceInfo } from "../core/types.js";
import type { ListenerReply } from "./listener-steps.js";

/** The reason of a Codex listener call in a thread whose activation policy is off. */
export const POLICY_OFF_REASON = "codex_listening_policy_off";

/**
 * The refusal of enroll, confirm and arm while the thread's activation policy is off: Codex listens for mentions only
 * with the policy on. Undefined when the policy is on, so the call goes on to its own checks. Revoke is not asked here.
 */
export async function policyOffReplyOf(
  workspace: WorkspaceInfo,
  threadId: string
): Promise<ListenerReply | undefined> {
  const enabled = policyOnOf(await readThreadPolicy(workspace, threadId));
  if (enabled) return undefined;
  return { decision: "refused", reason: POLICY_OFF_REASON };
}
