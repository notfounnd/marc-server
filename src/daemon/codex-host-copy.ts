/**
 * The Copy of a Codex session in remote mode. The click starts the workspace's host on demand, proves it answers an RPC,
 * and only then returns the exact resume line with the host's generation. The route acquires the slot for that generation
 * and opens the session on the host through `hostOpen`, so the owner is written before the line is handed out. A host that
 * does not answer returns its reason, and no line is given. The copy mode is a port: production answers "no-daemon" until
 * the copy-mode switch is in place, and tests inject any.
 */
import { codexRemoteCommandFor } from "../core/agent-launch.js";
import { listenUrlOf } from "./codex-host-endpoint.js";
import type { HostAnswer } from "./codex-host-entry.js";
import type { CodexNative } from "./codex-host-launch.js";
import type { HostOpen, HostOpenAnswer } from "./codex-host-sessions.js";

/** The copy a Codex session offers: the variant that runs without the shared server, or the remote one. */
export type CodexCopyMode = "no-daemon" | "remote";

export type RemoteCopyAnswer =
  | {
      status: "ready";
      text: string;
      socketUrl: string;
      generation: number;
      /** The native the daemon resolved for the host, which a client starts directly. */
      native?: CodexNative;
    }
  | { status: "unavailable"; reason: string };

export type CodexCopyPort = {
  /** The copy mode of a workspace, or the default without one. A preference, read from the settings file. */
  mode(workspaceRoot?: string): Promise<CodexCopyMode>;
  /** The exact remote resume line of an ended session, once the workspace's host answers. */
  remote(workspaceRoot: string, sessionId: string): Promise<RemoteCopyAnswer>;
  /** Opens a thread on the workspace's host, starting the host on demand. The gate of trust applies before the open. */
  hostOpen(workspaceRoot: string, open: HostOpen): Promise<HostOpenAnswer>;
  /** Frees the hosted owners that the workspace's live host does not hold, before the copy reads the slot's state. */
  releaseStale(workspaceRoot: string): Promise<void>;
};

export type RemoteCopyDeps = {
  ensure(workspaceRoot: string): Promise<HostAnswer>;
  /** Whether the host of a workspace key answers an RPC right now. */
  answers(workspaceKey: string): Promise<boolean>;
  open(workspaceRoot: string, open: HostOpen): Promise<HostOpenAnswer>;
  releaseStale(workspaceRoot: string): Promise<void>;
};

export function createCodexCopy(
  deps: RemoteCopyDeps,
  modeOf: (workspaceRoot?: string) => Promise<CodexCopyMode>
): CodexCopyPort {
  return {
    mode: modeOf,
    remote: async (workspaceRoot, sessionId) => {
      const host = await deps.ensure(workspaceRoot);
      if (host.status === "refused") {
        return { status: "unavailable", reason: host.reason };
      }
      const responds = await deps.answers(host.workspaceKey);
      if (!responds)
        return { status: "unavailable", reason: "host_not_responding" };
      const socketUrl = listenUrlOf(host.endpoint);
      const text = codexRemoteCommandFor(socketUrl, sessionId, workspaceRoot);
      return {
        status: "ready",
        text,
        socketUrl,
        generation: host.generation,
        ...(host.native === undefined ? {} : { native: host.native })
      };
    },
    hostOpen: (workspaceRoot, open) => deps.open(workspaceRoot, open),
    releaseStale: deps.releaseStale
  };
}
