import type { HostedListeningPort } from "../core/codex-host-listening.js";
import { listeningOf } from "./listener-verify.js";
import { codexSourcesOf, deriveStateOf } from "./presence-codex.js";

export { deriveStateOf };
import type { ProcessTablePort } from "./process-table-os.js";
import {
  slotKey,
  type PresenceSources,
  type BindingConflict,
  type SessionBinding,
  type SlotDetails,
  type SlotState,
  type SlotStateName
} from "../core/session-slots.js";
import {
  deriveSessionWarnings,
  type SessionWarning
} from "../core/session-warnings.js";
import type { MarcCommand, MarcRuntime } from "../mcp/listening-command.js";
import type {
  AgentProfileSummary,
  ChatMessage,
  DaemonLease,
  WorkspaceInfo
} from "../core/types.js";
import { listAgentProfiles, readThread } from "../core/workspace.js";
import type { SessionPresence } from "./presence.js";
import type { RegistryView } from "./session-file.js";
import type { SessionProbe, SessionRegistry } from "./session-registry.js";
import type { CodexCopyMode, CodexCopyPort } from "./codex-host-copy.js";
import type { ThreadFile, ThreadScope } from "./thread-store.js";
import { launchPart } from "./session-launch.js";
import { queueOverlayOf } from "./session-queue-overlay.js";

export { openCommandFor } from "./session-launch.js";

/**
 * Builds the read-only thread sessions view and the probe that acquire and
 * observe decisions share. Both derive state the same way, so they agree.
 * dataDir is the absolute daemon data directory, and daemonUrl is the address the daemon
 * listens on. The commands name both, so they open the daemon that produced them.
 * marcRuntime is the runtime the short `marc open` command starts from. Production reads this
 * process; tests fix it, so the command does not depend on how the test runner was started.
 */
export type SessionServices = {
  registry: SessionRegistry;
  presence: SessionPresence;
  leases: Map<string, DaemonLease>;
  dataDir: string;
  daemonUrl: () => string;
  marcRuntime: () => MarcRuntime;
  /** Whether the thread is closed. Without it a thread counts as open, so its warnings stay. */
  isClosed?: (scope: ThreadScope) => Promise<boolean>;
  /** The process table the waiter's identity and the turns' liveness read. Absent means the operating system's. */
  processes?: ProcessTablePort;
  /** The Codex Copy of the shared server: its mode for the view, and the remote line the click asks for. */
  codexCopy?: CodexCopyPort;
  /** The hosted channel and generation of Codex sessions, read by the listening judgment. Absent means none. */
  hosted?: HostedListeningPort;
};

/** What the open command needs from the services, so it can be built without a registry. */
export type OpenServices = Pick<
  SessionServices,
  "dataDir" | "daemonUrl" | "marcRuntime"
> & {
  /** The copy mode of Codex slots in this view. Absent means the variant that runs without the shared server. */
  codexCopyMode?: CodexCopyMode;
};

type BindingSummary = {
  origin: SessionBinding["origin"];
  generation: number;
  client: SessionBinding["client"];
  hostId: string;
  boundAt: string;
  endedAt?: string;
  conflicts: BindingConflict[];
};

export type SlotView = {
  profile: string;
  role?: string;
  state: SlotStateName;
  details: SlotDetails;
  sources: {
    agents: "available" | "unavailable";
    mcpLease: boolean;
    listening: boolean;
  };
  binding: BindingSummary | null;
  /** True when a message in this thread names this profile as its author, linked or not. */
  profileHasMessages: boolean;
  /**
   * The short `marc open` command. It is the CLI path that takes the ownership. An unbound slot
   * whose profile already posted carries --new, the one case `marc open` refuses without it.
   * Absent for a client that is not supported, so no path starts that session.
   */
  openCommand?: MarcCommand;
  /** The native command the UI copies: Claude's for an ended or unbound slot, Codex's for an ended one. */
  copyCommand?: { text: string };
  /** The remote Copy of a Codex slot: the `marc codex-open` line that the click copies, ready to run from any folder. */
  copyRemote?: MarcCommand;
  /** Why Copy is disabled by the client rather than the state: an unknown client, or a Codex id not named yet. */
  copyBlockedReason?: "unsupported_client" | "native_session_pending";
};

type SlotViewInput = {
  profile: AgentProfileSummary;
  /** The probe reading: what Copy and the launch part read. */
  state: SlotState;
  /** The state the view shows when the codex queue overlay applies. Absent means the probe is shown. */
  shown?: SlotState;
  sources: PresenceSources;
  posted: boolean;
  binding?: SessionBinding;
};

type SlotEntry = { bound: boolean; view: SlotView };

export async function buildThreadSessionsView(
  services: SessionServices,
  workspace: WorkspaceInfo,
  threadId: string
) {
  const thread = await readThread(workspace.rootPath, threadId);
  const messages: ChatMessage[] = thread.messages ?? [];
  const profiles = await listAgentProfiles(workspace.rootPath);
  const copyMode =
    (await services.codexCopy?.mode(workspace.rootPath)) ?? "no-daemon";
  const registry = await services.registry.read({
    workspaceId: workspace.id,
    threadId
  });
  // One view reads the runtime once, so the PATH scan is not repeated for every slot.
  const runtime = services.marcRuntime();
  const viewServices = {
    ...services,
    marcRuntime: () => runtime,
    codexCopyMode: copyMode
  };
  const entries = await Promise.all(
    profiles
      .filter((profile) => profile.role !== "user")
      .map((profile) =>
        slotEntry(
          viewServices,
          workspace,
          threadId,
          profile,
          registry,
          messages
        )
      )
  );
  const warnings = await sessionWarningsFor(services, workspace, threadId, {
    messages,
    profiles
  });
  const agents = await services.presence.agents();
  const leases = services.presence.mcpLeases(
    services.leases.values(),
    workspace.id
  );
  return {
    registry: registryStatus(registry),
    slots: entries.sort(byBoundFirst).map((entry) => entry.view),
    warnings,
    sources: {
      agents: agents.status,
      mcpLeases: leases.length,
      listening: "available"
    }
  };
}

/**
 * A closed thread shows no pending warnings: its mentions and handoffs ended with it, and its
 * session links are gone. The slots stay, so the view keeps its shape.
 */
async function sessionWarningsFor(
  services: SessionServices,
  workspace: WorkspaceInfo,
  threadId: string,
  input: Parameters<typeof deriveSessionWarnings>[0]
): Promise<SessionWarning[]> {
  const closed = await isThreadClosed(services, workspace, threadId);
  if (closed) return [];
  return deriveSessionWarnings(input);
}

async function isThreadClosed(
  services: SessionServices,
  workspace: WorkspaceInfo,
  threadId: string
): Promise<boolean> {
  if (!services.isClosed) return false;
  return services.isClosed({ workspaceId: workspace.id, threadId });
}

/**
 * The same derivation serves the GET view and the acquire and observe decisions. A caller that holds the
 * thread's file passes it, so a delegated listening counts in the slot's listening flag as well.
 */
export function probeFor(
  services: SessionServices,
  workspace: WorkspaceInfo,
  file?: ThreadFile
): SessionProbe {
  return async (binding) =>
    deriveStateOf(
      services,
      binding,
      await sourcesFor(services, workspace, binding, file)
    );
}

async function slotEntry(
  services: SessionServices,
  workspace: WorkspaceInfo,
  threadId: string,
  profile: AgentProfileSummary,
  registry: RegistryView,
  messages: readonly ChatMessage[]
): Promise<SlotEntry> {
  const posted = hasPosted(messages, profile.id);
  if (registry.status === "invalid") {
    const sources = await sourcesFor(services, workspace);
    const state: SlotState = {
      state: "unknown",
      details: {
        busy: false,
        listening: false,
        reason: "registry_invalid",
        pastConflict: false
      }
    };
    return {
      bound: false,
      view: slotView(services, workspace, threadId, {
        profile,
        state,
        sources,
        posted
      })
    };
  }
  const key = slotKey({
    workspaceId: workspace.id,
    threadId,
    profile: profile.id
  });
  const binding = registry.file.slots[key];
  const sources = await sourcesFor(services, workspace, binding, registry.file);
  const probe = await deriveStateOf(services, binding, sources);
  const shown = await queueOverlayOf(
    services.presence,
    workspace,
    binding,
    probe
  );
  return {
    bound: binding !== undefined,
    view: slotView(services, workspace, threadId, {
      profile,
      state: probe,
      shown,
      sources,
      posted,
      binding
    })
  };
}

/** A profile posted here when any message in the thread carries its agent id. */
function hasPosted(messages: readonly ChatMessage[], profile: string): boolean {
  return messages.some((message) => message.agentId === profile);
}

/**
 * One slot's view. The state shown is `shown` when the view overlays the probe, and the probe otherwise. The launch
 * part reads the probe `state`, so Copy decides from the same reading with or without the overlay.
 */
export function slotView(
  services: SessionServices,
  workspace: WorkspaceInfo,
  threadId: string,
  input: SlotViewInput
): SlotView {
  const { profile, state, sources, posted, binding } = input;
  const shown = input.shown ?? state;
  return {
    profile: profile.id,
    role: profile.role,
    state: shown.state,
    details: shown.details,
    sources: {
      agents: sources.agents.status,
      mcpLease: sources.mcpLeases.some(
        (lease) => lease.nativeSessionId === binding?.nativeSessionId
      ),
      listening: shown.details.listening
    },
    binding: binding ? summarize(binding) : null,
    profileHasMessages: posted,
    ...launchPart(services, workspace, threadId, input)
  };
}

/** The owner token is never summarized, so it cannot reach a GET response. */
function summarize(binding: SessionBinding): BindingSummary {
  return {
    origin: binding.origin,
    generation: binding.generation,
    client: binding.client,
    hostId: binding.hostId,
    boundAt: binding.boundAt,
    endedAt: binding.endedAt,
    conflicts: binding.conflicts
  };
}

/**
 * The presence sources of a slot. A Codex slot is judged by the host table, its leases, its hosted side and a verified
 * delegated listener. Its own wait lock does not count, because the lock names no owner instance. A Claude slot keeps
 * its listing and its own listening, and the Claude rules never read the host table.
 */
async function sourcesFor(
  services: SessionServices,
  workspace: WorkspaceInfo,
  binding?: SessionBinding,
  file?: ThreadFile
): Promise<PresenceSources> {
  const base = {
    hostId: services.presence.hostId,
    agents: await services.presence.agents(),
    mcpLeases: services.presence.mcpLeases(
      services.leases.values(),
      workspace.id
    )
  };
  if (binding?.client !== "codex") {
    const listening = await listeningOf(services, workspace, binding, file);
    return { ...base, listening };
  }
  return codexSourcesOf(services, workspace, binding, file, base);
}

function byBoundFirst(left: SlotEntry, right: SlotEntry): number {
  const bound = Number(right.bound) - Number(left.bound);
  if (bound !== 0) return bound;
  return left.view.profile.localeCompare(right.view.profile);
}

function registryStatus(view: RegistryView): {
  status: "ready" | "invalid";
  reason?: string;
} {
  if (view.status === "ready") return { status: "ready" };
  return { status: "invalid", reason: view.reason };
}
