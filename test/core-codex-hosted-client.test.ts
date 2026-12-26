import assert from "node:assert/strict";
import test from "node:test";
import {
  type CodexProcessesRead,
  type ProcessTableRead
} from "../src/core/process-table.js";
import { remoteOf } from "../src/core/codex-command-line.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import {
  isFreeState,
  type PresenceSources,
  type SessionBinding
} from "../src/core/session-slots.js";

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const RELEASED = "2026-11-18T11:30:00.000Z";
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const OWN = "unix:///run/mARC/own-host.sock";
const OTHER = "unix:///run/mARC/other-host.sock";

const TABLE: ProcessTableRead = {
  status: "available",
  rows: [{ pid: 4242, ppid: 1, startedAt: 9_000 }]
};

/** A session the previous daemon released: no owner, and its end recorded. The restart case. */
function releasedBinding(): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: "thread-1",
    profile: "codex-dev",
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner: {},
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: [],
    endedAt: RELEASED
  };
}

function resumeRead(remote: string | undefined): CodexProcessesRead {
  return {
    status: "available",
    resumes: [
      {
        pid: 4242,
        startedAt: 9_000,
        nativeSessionId: NATIVE,
        remote
      }
    ]
  };
}

function sourcesOf(
  read: CodexProcessesRead,
  hostEndpoint: string | undefined
): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: TABLE,
    codexLeases: [],
    codexProcesses: read,
    hostEndpoint
  };
}

test("a live resume that names this workspace host is a hosted client, online and not free", () => {
  const slot = deriveCodexSlotState(
    releasedBinding(),
    sourcesOf(resumeRead(OWN), OWN),
    NOW
  );
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "resume_hosted_client");
  assert.equal(isFreeState(slot.state), false);
  assert.equal(slot.resumedBy, undefined);
});

test("a live resume that names another URL keeps the process reason, and can be taken over by its own observer", () => {
  const slot = deriveCodexSlotState(
    releasedBinding(),
    sourcesOf(resumeRead(OTHER), OWN),
    NOW
  );
  assert.equal(slot.state, "online");
  assert.equal(slot.details.reason, "resume_process_found");
  assert.equal(slot.resumedBy?.pid, 4242);
});

test("a plain resume with no --remote keeps the process reason, as before", () => {
  const slot = deriveCodexSlotState(
    releasedBinding(),
    sourcesOf(resumeRead(undefined), OWN),
    NOW
  );
  assert.equal(slot.details.reason, "resume_process_found");
  assert.equal(slot.resumedBy?.pid, 4242);
});

test("without a known host endpoint, a resume that names a URL is not a hosted client", () => {
  const slot = deriveCodexSlotState(
    releasedBinding(),
    sourcesOf(resumeRead(OWN), undefined),
    NOW
  );
  assert.equal(slot.details.reason, "resume_process_found");
});

test("remoteOf reads the --remote value before the command, in both spellings", () => {
  assert.equal(remoteOf(`codex --remote "${OWN}" resume ${NATIVE}`), OWN);
  assert.equal(remoteOf(`codex --remote=${OWN} resume ${NATIVE}`), OWN);
});

test("remoteOf ignores the token-env option and a --remote that follows the command", () => {
  assert.equal(
    remoteOf(`codex --remote-auth-token-env TOKEN resume ${NATIVE}`),
    undefined
  );
  assert.equal(remoteOf(`codex resume ${NATIVE} --remote ${OWN}`), undefined);
});
