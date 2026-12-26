import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { workspaceInfoFor } from "../core/thread-wait-runtime.js";
import {
  DAEMON_RETRY_GAP_MS,
  SYSTEM_CLOCK,
  retryWithin
} from "../core/daemon-retry.js";
import {
  activationRouteOf,
  postActivation,
  type ActivationReply
} from "./activation-client.js";
import type { CallIdentity } from "./call-identity.js";
import { withResolvedThread } from "./resolved-thread.js";
import { gatedSchema, text, toolError } from "./responses.js";
import {
  registerMcpTool,
  type McpToolCoordinator
} from "./tool-registration.js";
import type { McpOptions } from "./types.js";

export type ListenerAction = "enroll" | "confirm" | "arm" | "revoke";

type ListenerInput = {
  action: ListenerAction;
  recipient?: string;
  enrollmentId?: string;
};

/** The input field each action needs. A missing field is refused before the daemon is asked. */
const REQUIRED: Record<ListenerAction, readonly (keyof ListenerInput)[]> = {
  enroll: ["recipient"],
  confirm: ["enrollmentId"],
  arm: ["recipient"],
  revoke: ["recipient"]
};

const LISTENER_TIMEOUT_MS = 5_000;
/**
 * The window of an arming call on the MCP path, shorter than the 60-second window of marc wait: an MCP client
 * cuts a tool call at about 60 seconds, so the call must answer before then. A daemon restart takes 3 to 5 seconds.
 */
export const LISTENER_DAEMON_WINDOW_MS = 30_000;

/** The actions that create or keep a listening. A turn the daemon runs once has none, so it is refused there. */
const LISTENING_ACTIONS: readonly ListenerAction[] = [
  "enroll",
  "confirm",
  "arm"
];

/**
 * The delegated listener of a Codex helper. The identity comes from the call's own `_meta`, never from the
 * input, and the daemon judges every action. Only a Codex call is served. The environment is the server's own,
 * so a turn the daemon runs once carries its run id here.
 */
export function registerListenerTool(
  server: McpServer,
  coordinator: McpToolCoordinator,
  workspaceRoot: string,
  options: McpOptions,
  env: NodeJS.ProcessEnv
): void {
  registerMcpTool(
    server,
    coordinator,
    "thread_listener",
    "Delegated wait of a Codex listener, for Codex calls only. Codex listens for mentions only while the thread's activation policy is on: with it off, enroll, confirm and arm are refused with codex_listening_policy_off, and the agent tells the human so in one line. revoke always works. enroll: a helper asks to be delegated. confirm: the principal confirms an enrollment. arm: the delegated helper arms its listener and gets a wait id for marc wait --wait-id. revoke: the principal removes the delegation.",
    gatedSchema({
      action: z.enum(["enroll", "confirm", "arm", "revoke"]),
      threadId: z.string().min(1),
      recipient: z.string().min(1).optional(),
      enrollmentId: z.string().min(1).optional()
    }),
    async (input, call) =>
      withResolvedThread(input, workspaceRoot, (threadId) =>
        listenerCall(options, workspaceRoot, threadId, input, call, env)
      )
  );
}

async function listenerCall(
  options: McpOptions,
  workspaceRoot: string,
  threadId: string,
  input: ListenerInput,
  call: CallIdentity | undefined,
  env: NodeJS.ProcessEnv
): Promise<ReturnType<typeof text>> {
  if (call?.client !== "codex") {
    return toolError("codex_only", "thread_listener serves Codex calls only.");
  }
  if (env.MARC_SUPERVISOR_RUN_ID && LISTENING_ACTIONS.includes(input.action)) {
    return toolError(
      "supervised_turn",
      "This turn was started by the mARC daemon and runs once, so no listener can be armed here."
    );
  }
  const missing = REQUIRED[input.action].find(
    (field) => input[field] === undefined
  );
  if (missing !== undefined) {
    return toolError(
      "invalid_input",
      `${missing} is required for ${input.action}.`
    );
  }
  const info = workspaceInfoFor(workspaceRoot);
  const windowMs = LISTENING_ACTIONS.includes(input.action)
    ? LISTENER_DAEMON_WINDOW_MS
    : 0;
  const reply = await retryWithin(
    () =>
      postActivation(
        options,
        activationRouteOf(info, threadId, `listeners/${input.action}`),
        {
          identity: call,
          recipient: input.recipient,
          enrollmentId: input.enrollmentId
        },
        LISTENER_TIMEOUT_MS
      ),
    isUnreachable,
    {
      windowMs,
      gapMs: DAEMON_RETRY_GAP_MS,
      clock: options.retryClock ?? SYSTEM_CLOCK
    }
  );
  return listenerReplyOf(input.action, reply);
}

/** The validity that every granted arm and confirm states, so the record itself says how long a listening lasts. */
export const LISTENING_VALIDITY =
  "The listening is valid only while this client process and its listener helper are alive. After closing, resuming or reopening the session, arm again.";

/** A granted answer carries its body, which for arm is the helper's own wait id. A refusal carries its reason. */
export function listenerReplyOf(
  action: ListenerAction,
  reply: ActivationReply
): ReturnType<typeof text> {
  if (!reply.ok) {
    return toolError(
      "daemon_unavailable",
      "The activation daemon could not be reached."
    );
  }
  if (reply.status === 200) return text(withValidity(action, reply.body));
  return toolError(
    "listener_refused",
    "The daemon refused the listener call.",
    reply.body
  );
}

/** A reply that says the daemon is unreachable, as during a restart: no answer at all, or a 5xx. A 4xx is final. */
function isUnreachable(reply: ActivationReply): boolean {
  if (!reply.ok) return reply.reason === "daemon_unreachable";
  return reply.status >= 500;
}

/** Only a granted arm or confirm gains the validity field; the body keeps every field the daemon sent. */
function withValidity(action: ListenerAction, body: unknown): unknown {
  const granted = action === "arm" || action === "confirm";
  if (!granted || typeof body !== "object" || body === null) return body;
  return { ...body, validity: LISTENING_VALIDITY };
}
