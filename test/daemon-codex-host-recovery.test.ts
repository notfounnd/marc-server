import assert from "node:assert/strict";
import test from "node:test";
import type { CodexProcessesRead } from "../src/core/process-table.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { recoverHostedClients } from "../src/daemon/codex-host-recovery.js";

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const OWN = "unix:///run/mARC/own-host.sock";
const OTHER = "unix:///run/mARC/other-host.sock";
const OWN_ROOT = "C:/work/own";
const OTHER_ROOT = "C:/work/other";

const ENDPOINTS = new Map<string, string>([
  [OWN_ROOT, OWN],
  [OTHER_ROOT, OTHER]
]);

function workspaces(): WorkspaceInfo[] {
  return [
    { id: "ws-own", rootPath: OWN_ROOT },
    { id: "ws-other", rootPath: OTHER_ROOT }
  ] as unknown as WorkspaceInfo[];
}

function readingOf(remote: string | undefined): CodexProcessesRead {
  return {
    status: "available",
    resumes: [{ pid: 4242, startedAt: 9_000, nativeSessionId: NATIVE, remote }]
  };
}

test("the host of a workspace that a live client names is started, and no other", async () => {
  const ensured: string[] = [];
  const started = await recoverHostedClients({
    workspaces: async () => workspaces(),
    endpointOf: (root) => ENDPOINTS.get(root) ?? "",
    readResumes: async () => readingOf(OWN),
    ensure: async (root) => {
      ensured.push(root);
    }
  });
  assert.deepEqual(ensured, [OWN_ROOT]);
  assert.deepEqual(started, ["ws-own"]);
});

test("a client that names a URL no workspace host owns starts nothing", async () => {
  const ensured: string[] = [];
  const started = await recoverHostedClients({
    workspaces: async () => workspaces(),
    endpointOf: (root) => ENDPOINTS.get(root) ?? "",
    readResumes: async () => readingOf("unix:///run/mARC/stranger.sock"),
    ensure: async (root) => {
      ensured.push(root);
    }
  });
  assert.deepEqual(ensured, []);
  assert.deepEqual(started, []);
});

test("an unreadable process reading starts nothing, so a missing reading is never a reason to start", async () => {
  const ensured: string[] = [];
  const started = await recoverHostedClients({
    workspaces: async () => workspaces(),
    endpointOf: (root) => ENDPOINTS.get(root) ?? "",
    readResumes: async () => ({
      status: "unavailable",
      reason: "command_line_unreadable"
    }),
    ensure: async (root) => {
      ensured.push(root);
    }
  });
  assert.deepEqual(ensured, []);
  assert.deepEqual(started, []);
});
