import assert from "node:assert/strict";
import test, { after } from "node:test";
import type {
  CodexProcessesRead,
  ProcessTableRead
} from "../src/core/process-table.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import {
  isFreeState,
  type PresenceSources,
  type SessionBinding
} from "../src/core/session-slots.js";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { remoteCopyAllowed } from "../src/daemon/session-launch.js";
import { createPermissionStore } from "../src/daemon/supervision-permission-store.js";
import { testSocketBase } from "./codex-host-socket-base.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";

after(cleanDirs);

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const RELEASED = "2026-11-18T11:30:00.000Z";
const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 4242, ppid: 1, startedAt: 9_000 }]
};

/** A session the daemon released when it stopped: no owner, and its end recorded. */
function releasedBinding(): SessionBinding {
  return {
    workspaceId: "ws-restart",
    threadId: "thread-restart",
    profile: "codex-dev",
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-restart",
    origin: "open",
    generation: 1,
    owner: {},
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: [],
    endedAt: RELEASED
  };
}

function resumesOf(remote: string): CodexProcessesRead {
  return {
    status: "available",
    resumes: [{ pid: 4242, startedAt: 9_000, nativeSessionId: NATIVE, remote }]
  };
}

test(
  "a daemon restart starts the host a live Codex client names, and that client's slot becomes copyable",
  { timeout: 180_000 },
  async (t) => {
    const dataDir = dirOf();
    const root = dirOf();
    const workspace = {
      id: "ws-restart",
      rootPath: root
    } as unknown as WorkspaceInfo;
    const codexHosts = createDaemonCodexServices(dataDir, {
      socketBase: testSocketBase(dataDir),
      launch: fakeLaunchOf(dataDir),
      readResumes: async () => resumesOf(codexHosts.endpointOf(root))
    });
    t.after(() => codexHosts.hosts.shutdown());
    codexHosts.bindApprovals(
      {
        now: () => new Date(NOW).toISOString(),
        permissions: createPermissionStore({ now: () => NOW })
      },
      async () => [workspace]
    );

    assert.equal(codexHosts.generationOf(root), undefined);
    await codexHosts.recoverStartup();
    assert.notEqual(codexHosts.generationOf(root), undefined);

    const endpoint = codexHosts.endpointOf(root);
    const sources: PresenceSources = {
      hostId: "host-restart",
      agents: { status: "unavailable", reason: "command_failed" },
      mcpLeases: [],
      listening: false,
      hostTable: TABLE,
      codexLeases: [],
      codexProcesses: resumesOf(endpoint),
      hostEndpoint: endpoint
    };
    const slot = deriveCodexSlotState(releasedBinding(), sources, NOW);
    assert.equal(slot.details.reason, "resume_hosted_client");
    assert.equal(isFreeState(slot.state), false);
    assert.equal(remoteCopyAllowed(slot), true);
  }
);
