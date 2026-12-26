import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { writeThreadPolicy } from "../src/core/activation-policy-store.js";
import type {
  CodexNativeFact,
  CodexProcessesRead
} from "../src/core/process-table.js";
import type {
  PresenceSources,
  SessionBinding,
  SlotState,
  SlotStateName
} from "../src/core/session-slots.js";
import type { AgentProfileSummary } from "../src/core/types.js";
import type { MarcRuntime } from "../src/mcp/listening-command.js";
import type { SessionPresence } from "../src/daemon/presence.js";
import { HOSTED_LIVE_REASONS } from "../src/core/session-state-codex.js";
import { remoteCopyAllowed } from "../src/daemon/session-launch.js";
import {
  LISTENING_QUEUE_REASON,
  queueOverlayOf
} from "../src/daemon/session-queue-overlay.js";
import { slotView, type SessionServices } from "../src/daemon/session-views.js";
import {
  CLOCK_ISO,
  policyFor,
  workspaceInfo
} from "./daemon-thread-state-fixtures.js";

const THREAD = "thread-queue-view";
const HOST = "host-a";
const TUI_PID = 300;
const TUI_START = 5000;
/** The live TUI owner, as the host's table lists it: no resume, so it was opened by hand. */
const OWNER_ROW: CodexNativeFact = { pid: TUI_PID, startedAt: TUI_START };
const LIVE_READ: CodexProcessesRead = {
  status: "available",
  resumes: [],
  natives: [OWNER_ROW]
};
const DEAD_READ: CodexProcessesRead = {
  status: "available",
  resumes: [],
  natives: []
};
const REMOTE_READ: CodexProcessesRead = {
  status: "available",
  resumes: [],
  natives: [{ ...OWNER_ROW, remote: "ws://127.0.0.1:4500" }]
};
const BINDING: SessionBinding = {
  workspaceId: "ws-1",
  threadId: THREAD,
  profile: "codex-dev",
  client: "codex",
  nativeSessionId: "native-queue-view",
  hostId: HOST,
  origin: "open",
  generation: 1,
  owner: { clientPid: TUI_PID, clientStartedAt: TUI_START },
  boundAt: CLOCK_ISO,
  conflicts: []
};
const RUNTIME: MarcRuntime = {
  execPath: "/usr/bin/node",
  execArgv: [],
  script: "/srv/marc/dist/cli.js"
};
const PROFILE = { id: "codex-dev", client: "codex" } as AgentProfileSummary;
const SOURCES = {
  agents: { status: "available" },
  mcpLeases: []
} as unknown as PresenceSources;

function presenceWith(read: CodexProcessesRead): SessionPresence {
  return {
    hostId: HOST,
    codexProcesses: async () => read,
    hostTable: async () => ({ status: "available", rows: [] })
  } as unknown as SessionPresence;
}

function probeOf(
  state: SlotStateName,
  reason: string,
  busy = false
): SlotState {
  return {
    state,
    details: { busy, listening: false, reason, pastConflict: false }
  };
}

/** A workspace in a temporary folder, whose thread policy is on or off. */
async function withWorkspace(t: TestContext, enabled: boolean) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "marc-queue-view-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const info = workspaceInfo(dataDir);
  await writeThreadPolicy(info, THREAD, policyFor("rev-1", enabled));
  return info;
}

const SHOWN_OVER = [
  ["online", "resume_process_found"],
  ["online", "identified_call_fresh"],
  ["unknown", "idle_no_call"],
  ["unknown", "lease_expired_host_alive"]
] as const;

for (const [state, reason] of SHOWN_OVER) {
  test(`a ${reason} reading shows as online listening_queue, listening, when the queue listens`, async (t) => {
    const info = await withWorkspace(t, true);
    const shown = await queueOverlayOf(
      presenceWith(LIVE_READ),
      info,
      BINDING,
      probeOf(state, reason)
    );
    assert.deepEqual(shown, {
      state: "online",
      details: {
        busy: false,
        listening: true,
        reason: LISTENING_QUEUE_REASON,
        pastConflict: false
      }
    });
  });
}

test("the overlay keeps the busy state of the probe, and a handoff marker is a TUI state, not the daemon's turn", async (t) => {
  const info = await withWorkspace(t, true);
  const shown = await queueOverlayOf(
    presenceWith(LIVE_READ),
    info,
    BINDING,
    probeOf("online", "notified", true)
  );
  assert.deepEqual(shown.details, {
    busy: true,
    listening: true,
    reason: LISTENING_QUEUE_REASON,
    pastConflict: false
  });
});

test("with the thread policy off the probe is shown unchanged", async (t) => {
  const info = await withWorkspace(t, false);
  const probe = probeOf("unknown", "idle_no_call");
  const shown = await queueOverlayOf(
    presenceWith(LIVE_READ),
    info,
    BINDING,
    probe
  );
  assert.deepEqual(shown, probe);
});

test("a TUI with --remote is not a queue listener, so the probe is shown unchanged", async (t) => {
  const info = await withWorkspace(t, true);
  const probe = probeOf("unknown", "lease_expired_host_alive");
  const shown = await queueOverlayOf(
    presenceWith(REMOTE_READ),
    info,
    BINDING,
    probe
  );
  assert.deepEqual(shown, probe);
});

test("a dead owner without a resume proof leaves the probe unchanged", async (t) => {
  const info = await withWorkspace(t, true);
  const probe = probeOf("unknown", "idle_no_call");
  const shown = await queueOverlayOf(
    presenceWith(DEAD_READ),
    info,
    BINDING,
    probe
  );
  assert.deepEqual(shown, probe);
});

test("a background exec run of the slot is no TUI, so the view keeps turn_running", async (t) => {
  const info = await withWorkspace(t, true);
  const probe = probeOf("online", "turn_running", true);
  const exec: CodexProcessesRead = {
    status: "available",
    resumes: [],
    natives: [{ pid: TUI_PID, startedAt: TUI_START, notTui: true }]
  };
  const shown = await queueOverlayOf(presenceWith(exec), info, BINDING, probe);
  assert.deepEqual(shown, probe);
});

test("a hosted reason is never replaced by the queue reading, even when the queue would listen", async (t) => {
  const info = await withWorkspace(t, true);
  const presence = presenceWith(LIVE_READ);
  const control = probeOf("online", "identified_call_fresh", false);
  const overlaid = await queueOverlayOf(presence, info, BINDING, control);
  assert.equal(overlaid.details.reason, LISTENING_QUEUE_REASON);
  for (const reason of HOSTED_LIVE_REASONS) {
    for (const busy of [false, true]) {
      const probe = probeOf("online", reason, busy);
      assert.deepEqual(
        await queueOverlayOf(presence, info, BINDING, probe),
        probe
      );
    }
  }
});

test("the daemon's own turn keeps turn_running even with a live TUI owner of the slot", async (t) => {
  const info = await withWorkspace(t, true);
  const probe = probeOf("online", "turn_running", true);
  const shown = await queueOverlayOf(
    presenceWith(LIVE_READ),
    info,
    BINDING,
    probe
  );
  assert.deepEqual(shown, probe);
});

test("an ended session is not overlaid, even when its owner is alive", async (t) => {
  const info = await withWorkspace(t, true);
  const probe = probeOf("ended", "released");
  const shown = await queueOverlayOf(
    presenceWith(LIVE_READ),
    info,
    BINDING,
    probe
  );
  assert.deepEqual(shown, probe);
});

test("the Copy parts and the remote gate read the probe, so the overlay changes no copy", async (t) => {
  const info = await withWorkspace(t, true);
  const probe = probeOf("unknown", "idle_no_call");
  const shown = await queueOverlayOf(
    presenceWith(LIVE_READ),
    info,
    BINDING,
    probe
  );
  assert.equal(shown.details.reason, LISTENING_QUEUE_REASON);
  assert.equal(remoteCopyAllowed(shown), false);
  const services = {
    marcRuntime: () => RUNTIME,
    dataDir: info.rootPath,
    daemonUrl: () => "http://127.0.0.1:4999",
    codexCopyMode: "no-daemon"
  } as unknown as SessionServices;
  const plain = slotView(services, info, THREAD, {
    profile: PROFILE,
    state: probe,
    sources: SOURCES,
    posted: false,
    binding: BINDING
  });
  const overlaid = slotView(services, info, THREAD, {
    profile: PROFILE,
    state: probe,
    shown,
    sources: SOURCES,
    posted: false,
    binding: BINDING
  });
  assert.equal(overlaid.state, "online");
  assert.equal(overlaid.details.reason, LISTENING_QUEUE_REASON);
  assert.equal(overlaid.sources.listening, true);
  assert.equal(overlaid.copyRemote, undefined);
  assert.deepEqual(
    {
      open: overlaid.openCommand,
      copy: overlaid.copyCommand,
      remote: overlaid.copyRemote,
      blocked: overlaid.copyBlockedReason
    },
    {
      open: plain.openCommand,
      copy: plain.copyCommand,
      remote: plain.copyRemote,
      blocked: plain.copyBlockedReason
    }
  );
});
