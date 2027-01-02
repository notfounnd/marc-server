import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { WorkspaceStatus } from "../src/core/types.js";
import { loadDaemonConfig } from "../src/daemon/config.js";
import { createDaemonServer } from "../src/daemon/server.js";
import { recallMemory } from "../src/core/workspace-memory.js";
import { initWorkspace } from "../src/core/workspace.js";
import { waitUntil } from "./wait-until.js";

const TOKEN = "scope-token";
const AUTHORIZED = { authorization: `Bearer ${TOKEN}` };

// The two module statuses that the full status reads from one workspace.
const READY_WORKSPACE_STATUS = {
  ok: true,
  modules: {
    threadIndex: { status: "ready" },
    memory: { status: "ready" }
  }
} as unknown as WorkspaceStatus;

const UNSUPPORTED_SCOPES = [
  { query: "?scope=full", case: "a value that is not supported" },
  { query: "?scope=DAEMON", case: "an upper-case light scope" },
  { query: "?scope=", case: "an empty scope" },
  { query: "?scope=daemon&scope=daemon", case: "a repeated light scope" },
  { query: "?scope=daemon&scope=full", case: "a repeated scope with a value" }
];

const REFUSED_CALLS: Array<{ headers: Record<string, string>; case: string }> =
  [
    { headers: {}, case: "no token" },
    { headers: { authorization: "Bearer wrong-token" }, case: "a wrong token" }
  ];

type Daemon = Awaited<ReturnType<typeof createDaemonServer>>;

async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** A daemon whose workspace reader counts each call; the reads are recorded in readRoots. */
async function startDaemon(
  readRoots: string[]
): Promise<{ server: Daemon; baseUrl: string }> {
  const dataDir = await tempDir("marc-daemon-scope-");
  const config = await loadDaemonConfig({ dataDir, token: TOKEN, port: 0 });
  const server = await createDaemonServer(config, {
    memoryRecall: recallMemory,
    workspaceStatus: async (rootPath) => {
      readRoots.push(rootPath);
      return READY_WORKSPACE_STATUS;
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address === "object");
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function registerWorkspace(baseUrl: string): Promise<void> {
  const workspace = await initWorkspace(await tempDir("marc-workspace-"));
  const response = await fetch(`${baseUrl}/api/workspaces`, {
    method: "POST",
    headers: { ...AUTHORIZED, "content-type": "application/json" },
    body: JSON.stringify(workspace)
  });
  assert.equal(response.status, 200);
  await response.text();
}

async function getStatus(
  baseUrl: string,
  query: string,
  headers: Record<string, string> = AUTHORIZED
): Promise<{ status: number; text: string }> {
  const response = await fetch(`${baseUrl}/api/status${query}`, { headers });
  return { status: response.status, text: await response.text() };
}

function stableDaemonModule(body: {
  modules: { daemon: Record<string, unknown> };
}): Record<string, unknown> {
  const {
    uptimeMs: _uptimeMs,
    idleForMs: _idleForMs,
    ...stable
  } = body.modules.daemon;
  return stable;
}

test("scope=daemon answers the daemon module and reads no registered workspace", async () => {
  const readRoots: string[] = [];
  const { server, baseUrl } = await startDaemon(readRoots);
  try {
    await registerWorkspace(baseUrl);
    const baseline = readRoots.length;
    const response = await getStatus(baseUrl, "?scope=daemon");
    assert.deepEqual(readRoots.slice(baseline), []);
    assert.equal(response.status, 200);
    const body = JSON.parse(response.text) as {
      ok: boolean;
      sqlite: boolean;
      modules: Record<string, unknown>;
    };
    assert.deepEqual(Object.keys(body), ["ok", "sqlite", "modules"]);
    assert.deepEqual(Object.keys(body.modules), ["daemon"]);
    assert.equal(body.ok, true);
  } finally {
    server.close();
  }
});

test("without the parameter the full status keeps its shape and reads the registered workspace", async () => {
  const readRoots: string[] = [];
  const { server, baseUrl } = await startDaemon(readRoots);
  try {
    await registerWorkspace(baseUrl);
    const baseline = readRoots.length;
    const response = await getStatus(baseUrl, "");
    assert.equal(response.status, 200);
    assert.equal(readRoots.slice(baseline).length, 1);
    const body = JSON.parse(response.text) as {
      modules: Record<string, unknown>;
    };
    assert.deepEqual(Object.keys(body.modules), [
      "daemon",
      "workspaceRegistry",
      "threadIndex",
      "memory"
    ]);
  } finally {
    server.close();
  }
});

test("the light and the full status report the same modules.daemon content", async () => {
  const { server, baseUrl } = await startDaemon([]);
  try {
    const light = await getStatus(baseUrl, "?scope=daemon");
    const full = await getStatus(baseUrl, "");
    const lightBody = JSON.parse(light.text) as {
      modules: { daemon: Record<string, unknown> };
    };
    const fullBody = JSON.parse(full.text) as {
      modules: { daemon: Record<string, unknown> };
    };
    assert.deepEqual(
      stableDaemonModule(lightBody),
      stableDaemonModule(fullBody)
    );
  } finally {
    server.close();
  }
});

test("an unsupported scope answers 400 and names the supported value", async () => {
  const { server, baseUrl } = await startDaemon([]);
  try {
    for (const row of UNSUPPORTED_SCOPES) {
      const response = await getStatus(baseUrl, row.query);
      assert.equal(response.status, 400, row.case);
      assert.match(response.text, /scope=daemon/, row.case);
    }
  } finally {
    server.close();
  }
});

test("the token is still required with and without the light scope", async () => {
  const { server, baseUrl } = await startDaemon([]);
  try {
    for (const query of ["?scope=daemon", ""]) {
      for (const row of REFUSED_CALLS) {
        const response = await getStatus(baseUrl, query, row.headers);
        assert.equal(response.status, 401, `${row.case} ${query}`);
      }
    }
  } finally {
    server.close();
  }
});

test("scope=daemon is not counted as external activity", async () => {
  const { server, baseUrl } = await startDaemon([]);
  try {
    const activity = await fetch(`${baseUrl}/api/workspaces`, {
      headers: AUTHORIZED
    });
    await activity.text();
    const activityRecordedAt = Date.now();
    // The wait keeps the gap at 50 ms, so a probe counted as activity would read near zero.
    await waitUntil(() => Date.now() - activityRecordedAt >= 50);
    const sentAt = Date.now();
    const response = await getStatus(baseUrl, "?scope=daemon");
    const body = JSON.parse(response.text) as {
      modules: { daemon: { idleForMs: number } };
    };
    assert.ok(
      body.modules.daemon.idleForMs >= sentAt - activityRecordedAt,
      `idleForMs ${body.modules.daemon.idleForMs} was reset by the probe`
    );
  } finally {
    server.close();
  }
});
