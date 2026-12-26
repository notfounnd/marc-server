import assert from "node:assert/strict";
import test from "node:test";
import type {
  SessionBinding,
  SlotState,
  SlotStateName
} from "../src/core/session-slots.js";
import type { AgentProfileSummary, WorkspaceInfo } from "../src/core/types.js";
import { launchPart, type LaunchInput } from "../src/daemon/session-launch.js";
import type { OpenServices } from "../src/daemon/session-views.js";

const WORKSPACE = { id: "ws-hosted", rootPath: "C:/unused" } as WorkspaceInfo;
const NATIVE_ID = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const PROFILE = {
  id: "codex-software-architect",
  role: "architect",
  model: "gpt-6.1-sol",
  client: "codex",
  description: "Codex architect for the hosted precedence test."
} as AgentProfileSummary;

type Mode = "no-daemon" | "remote";

function servicesOf(mode: Mode): OpenServices {
  return {
    dataDir: "C:/unused",
    daemonUrl: () => "http://127.0.0.1:4187",
    marcRuntime: () => ({ execPath: "C:/Tools/node.exe", execArgv: [] }),
    codexCopyMode: mode
  } as unknown as OpenServices;
}

function inputOf(
  state: SlotStateName,
  reason: string,
  nativeSessionId: string | undefined
): LaunchInput {
  const binding = {
    workspaceId: WORKSPACE.id,
    threadId: "thread-hosted",
    profile: PROFILE.id,
    client: "codex",
    nativeSessionId,
    owner: {}
  } as unknown as SessionBinding;
  const slot = {
    state,
    details: { busy: false, listening: false, reason, pastConflict: false }
  } as unknown as SlotState;
  return { profile: PROFILE, state: slot, posted: true, binding };
}

type Row = {
  name: string;
  mode: Mode;
  state: SlotStateName;
  reason: string;
  nativeSessionId: string | undefined;
  remote: boolean;
  line: boolean;
};

const ROWS: readonly Row[] = [
  {
    name: "switch off, host holds a listening session: remote codex-open copy, no no-daemon line",
    mode: "no-daemon",
    state: "online",
    reason: "listening_hosted",
    nativeSessionId: NATIVE_ID,
    remote: true,
    line: false
  },
  {
    name: "switch off, host holds an idle session: remote codex-open copy",
    mode: "no-daemon",
    state: "online",
    reason: "hosted_idle",
    nativeSessionId: NATIVE_ID,
    remote: true,
    line: false
  },
  {
    name: "switch off, host holds a client-resumed session: remote codex-open copy",
    mode: "no-daemon",
    state: "online",
    reason: "resume_hosted_client",
    nativeSessionId: NATIVE_ID,
    remote: true,
    line: false
  },
  {
    name: "switch off, host holds a session with no native id: no copy at all",
    mode: "no-daemon",
    state: "online",
    reason: "listening_hosted",
    nativeSessionId: undefined,
    remote: false,
    line: false
  },
  {
    name: "switch off, host released the session: no-daemon line again",
    mode: "no-daemon",
    state: "ended",
    reason: "released",
    nativeSessionId: NATIVE_ID,
    remote: false,
    line: true
  },
  {
    name: "switch on, host released the session: codex-open copy as today",
    mode: "remote",
    state: "ended",
    reason: "released",
    nativeSessionId: NATIVE_ID,
    remote: true,
    line: false
  },
  {
    name: "switch on, host holds a listening session: codex-open copy as today",
    mode: "remote",
    state: "online",
    reason: "listening_hosted",
    nativeSessionId: NATIVE_ID,
    remote: true,
    line: false
  },
  {
    name: "switch off, a native resume outside the host: no copy",
    mode: "no-daemon",
    state: "online",
    reason: "resume_process_found",
    nativeSessionId: NATIVE_ID,
    remote: false,
    line: false
  }
];

for (const row of ROWS) {
  test(row.name, () => {
    const part = launchPart(
      servicesOf(row.mode),
      WORKSPACE,
      "thread-hosted",
      inputOf(row.state, row.reason, row.nativeSessionId)
    );
    assert.equal(part.copyRemote !== undefined, row.remote);
    assert.equal(part.copyCommand !== undefined, row.line);
    assert.equal(
      part.copyRemote?.shell.includes("codex-open") === true,
      row.remote
    );
  });
}
