import {
  clientOf,
  codexCopyCommandFor,
  copyCommandFor,
  type CopyContext,
  type ProfileClient
} from "../core/agent-launch.js";
import {
  isFreeState,
  type SessionBinding,
  type SlotState,
  type SlotStateName
} from "../core/session-slots.js";
import { HOSTED_LIVE_REASONS } from "../core/session-state-codex.js";
import type { AgentProfileSummary, WorkspaceInfo } from "../core/types.js";
import {
  buildCodexOpenCommand,
  buildOpenCommand,
  type MarcCommand
} from "../mcp/listening-command.js";
import { DEFAULT_DAEMON_URL } from "./config.js";
import type { OpenServices } from "./session-views.js";

/**
 * The launch part of a slot view: the short `marc open` command and the native Copy command. A
 * profile whose client is unknown gets neither, only the reason its Copy is blocked, so no open path
 * starts that session. A Codex profile gets a copy command and never an open command: `marc open`
 * stays refused for it. It is split from session-views.ts to keep that module in budget.
 */
export type LaunchPart = {
  openCommand?: MarcCommand;
  copyCommand?: { text: string };
  /** The Codex remote Copy: the `marc codex-open` line that the click copies, built here with the server's runtime. */
  copyRemote?: MarcCommand;
  copyBlockedReason?: "unsupported_client" | "native_session_pending";
};

export type LaunchInput = {
  profile: AgentProfileSummary;
  state: SlotState;
  posted: boolean;
  binding?: SessionBinding;
};

/** The short `marc open` command of a slot. --new is set for an unbound slot whose profile already posted. */
export function openCommandFor(
  services: OpenServices,
  workspace: WorkspaceInfo,
  threadId: string,
  profile: string,
  newSession: boolean
): MarcCommand {
  return buildOpenCommand({
    runtime: services.marcRuntime(),
    workspaceRoot: workspace.rootPath,
    threadId,
    profile,
    dataDir: services.dataDir,
    daemonUrl: services.daemonUrl(),
    defaultDaemonUrl: DEFAULT_DAEMON_URL,
    newSession
  });
}

/** What a client's launch part is built from. */
type LaunchArgs = {
  services: OpenServices;
  workspace: WorkspaceInfo;
  threadId: string;
  input: LaunchInput;
};

/** Dispatch table: each client builds its own launch part. A client without a row has no commands. */
const LAUNCH_BY_CLIENT: Partial<
  Record<ProfileClient, (args: LaunchArgs) => LaunchPart>
> = {
  "claude-code": claudeLaunchPart,
  codex: codexLaunchPart
};

/**
 * The launch part of a profile's slot, built by the profile's client. An unknown client gets no
 * command, only the reason its Copy is blocked.
 */
export function launchPart(
  services: OpenServices,
  workspace: WorkspaceInfo,
  threadId: string,
  input: LaunchInput
): LaunchPart {
  const client = clientOf(input.profile);
  const build = client === undefined ? undefined : LAUNCH_BY_CLIENT[client];
  if (build === undefined) return { copyBlockedReason: "unsupported_client" };
  return build({ services, workspace, threadId, input });
}

function claudeLaunchPart({
  services,
  workspace,
  threadId,
  input
}: LaunchArgs): LaunchPart {
  const { profile, state, posted, binding } = input;
  return {
    openCommand: openCommandFor(
      services,
      workspace,
      threadId,
      profile.id,
      state.state === "unbound" && posted
    ),
    ...copyPart(state.state, threadId, profile.id, binding)
  };
}

/**
 * The Codex copy is `codex --cd "<workspace>" --no-daemon --enable wake_on_agent_messages resume <id>` for an
 * ended session that has its native id. The workspace folder is the root of the workspace the slot belongs to.
 * A binding whose id the App Server has not named yet is blocked with its own reason, and an unbound slot has
 * no command. A session that the workspace host holds takes the remote line whatever the switch says.
 */
function codexLaunchPart({
  services,
  workspace,
  threadId,
  input
}: LaunchArgs): LaunchPart {
  const { profile, state, binding } = input;
  if (binding?.nativeSessionPending === true) {
    return { copyBlockedReason: "native_session_pending" };
  }
  if (codexCopyRouteOf(services.codexCopyMode, state) === "remote") {
    return remoteLaunchPart(services, workspace, threadId, input);
  }
  const copy = codexCopyCommandFor(
    state.state,
    {
      threadId,
      profile: profile.id,
      nativeSessionId: binding?.nativeSessionId
    },
    workspace.rootPath
  );
  if (copy === undefined) return {};
  return { copyCommand: copy };
}

/**
 * The remote Copy carries its line from the daemon, so the click copies it at once. It is offered only with the native
 * id of a free session, or of a session that the daemon's current host holds and is alive. The state decides both, and
 * the observed owner, not the switch's value, says where the session runs. The `codex-open` command checks the same
 * state again when it runs.
 */
function remoteLaunchPart(
  services: OpenServices,
  workspace: WorkspaceInfo,
  threadId: string,
  input: LaunchInput
): LaunchPart {
  const { profile, state, binding } = input;
  if (binding?.nativeSessionId === undefined) return {};
  if (!remoteCopyAllowed(state)) return {};
  return {
    copyRemote: buildCodexOpenCommand({
      runtime: services.marcRuntime(),
      workspaceRoot: workspace.rootPath,
      threadId,
      profile: profile.id,
      dataDir: services.dataDir,
      daemonUrl: services.daemonUrl(),
      defaultDaemonUrl: DEFAULT_DAEMON_URL
    })
  };
}

export function remoteCopyAllowed(state: SlotState): boolean {
  if (isFreeState(state.state)) return true;
  return HOSTED_LIVE_REASONS.has(state.details.reason);
}

/**
 * Where a Codex Copy goes, decided in this one place. A session the workspace host holds takes the remote line
 * whatever the switch says, because a local resume would open a second writer on it. The switch decides only for
 * the sessions the host does not hold.
 */
export function codexCopyRouteOf(
  mode: OpenServices["codexCopyMode"],
  state: SlotState
): "remote" | "local" {
  if (HOSTED_LIVE_REASONS.has(state.details.reason)) return "remote";
  if (mode === "remote") return "remote";
  return "local";
}

function copyPart(
  state: SlotStateName,
  threadId: string,
  profile: string,
  binding: SessionBinding | undefined
): { copyCommand?: { text: string } } {
  const context: CopyContext = {
    threadId,
    profile,
    nativeSessionId: binding?.nativeSessionId
  };
  const copy = copyCommandFor(state, context);
  if (copy === undefined) return {};
  return { copyCommand: copy };
}
