import assert from "node:assert/strict";
import test from "node:test";
import type {
  BindingOwner,
  SessionBinding,
  SlotState
} from "../src/core/session-slots.js";
import type { AgentProfileSummary, WorkspaceInfo } from "../src/core/types.js";
import { DEFAULT_DAEMON_URL } from "../src/daemon/config.js";
import { launchPart, type LaunchInput } from "../src/daemon/session-launch.js";
import type { OpenServices } from "../src/daemon/session-views.js";

const RECENT = "2026-11-18T11:59:50.000Z";
const RELEASED = "2026-11-18T11:30:00.000Z";
const HOST_PID = 300;
const HOST_START = 5_000;
const OWNER_LIVE: BindingOwner = {
  clientPid: HOST_PID,
  clientStartedAt: HOST_START
};
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const WORKSPACE: WorkspaceInfo = {
  id: "ws-1",
  rootPath: "C:/unused"
} as WorkspaceInfo;

function bindingOf(
  owner: BindingOwner,
  extra: Partial<SessionBinding> = {}
): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: "thread-1",
    profile: "codex-dev",
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner,
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: [],
    ...extra
  };
}

const PROFILE = {
  id: "codex-dev",
  role: "developer",
  model: "gpt-6.1-sol",
  client: "codex",
  description: "Codex developer for the remote gate test."
} as AgentProfileSummary;

function remoteServices(): OpenServices {
  return {
    codexCopyMode: "remote",
    dataDir: `${WORKSPACE.rootPath}/.marc-daemon`,
    daemonUrl: () => DEFAULT_DAEMON_URL,
    marcRuntime: () => ({ execPath: "C:/Tools/node.exe", execArgv: [] })
  } as unknown as OpenServices;
}

function inputOf(state: SlotState, binding: SessionBinding): LaunchInput {
  return { profile: PROFILE, state, posted: true, binding };
}

function slotOf(state: string, reason: string): SlotState {
  return {
    state: state as SlotState["state"],
    details: { busy: false, listening: false, reason, pastConflict: false }
  };
}

const REMOTE_ROWS: Array<{
  name: string;
  state: SlotState;
  binding: SessionBinding;
  copyRemote: boolean;
}> = [
  {
    name: "a free ended session is copied through the daemon",
    state: slotOf("ended", "released"),
    binding: bindingOf({}, { endedAt: RELEASED }),
    copyRemote: true
  },
  {
    name: "a hosted session on the current host listens and is copied",
    state: slotOf("online", "listening_hosted"),
    binding: bindingOf({ hostGeneration: 3 }),
    copyRemote: true
  },
  {
    name: "a hosted session on the current host, idle, is copied",
    state: slotOf("online", "hosted_idle"),
    binding: bindingOf({ hostGeneration: 3 }),
    copyRemote: true
  },
  {
    name: "a native resume blocks the copy of a session that is not hosted",
    state: slotOf("online", "resume_process_found"),
    binding: bindingOf({}),
    copyRemote: false
  },
  {
    name: "a hosted session from an earlier generation is not copied",
    state: slotOf("unknown", "hosted_generation_stale"),
    binding: bindingOf({ hostGeneration: 2 }),
    copyRemote: false
  },
  {
    name: "a running turn is not copied",
    state: slotOf("online", "turn_running"),
    binding: bindingOf({
      ownerToken: "token-1",
      lastHeartbeatAt: RECENT,
      ...OWNER_LIVE
    }),
    copyRemote: false
  }
];

for (const row of REMOTE_ROWS) {
  test(`remote copy follows the observed state: ${row.name}`, () => {
    const part = launchPart(
      remoteServices(),
      WORKSPACE,
      "thread-1",
      inputOf(row.state, row.binding)
    );
    assert.equal(part.copyRemote !== undefined, row.copyRemote);
  });
}
