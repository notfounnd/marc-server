import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadDaemonConfig } from "../src/daemon/config.js";
import { getDaemonStatus } from "../src/daemon/lifecycle.js";

type Route = (response: http.ServerResponse) => void;

const DAEMON_MODULE = {
  status: "ready",
  pid: 4242,
  mode: "foreground",
  url: "http://127.0.0.1:4187",
  autoIdleMs: 0,
  idleForMs: 0,
  activeUiClients: 0,
  leases: []
};

const LIGHT_BODY = {
  ok: true,
  sqlite: true,
  modules: { daemon: DAEMON_MODULE }
};

const FULL_BODY = {
  ok: true,
  sqlite: true,
  modules: {
    daemon: DAEMON_MODULE,
    workspaceRegistry: { status: "ready", workspaceCount: 0 },
    threadIndex: { status: "ready", workspaces: {} },
    memory: { status: "ready", workspaces: {} }
  }
};

/** Answers with the given body and status 200. */
function answerWith(body: unknown): Route {
  return (response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
}

/** Never answers, so the request stays open until the client gives up. */
const HOLD_OPEN: Route = () => undefined;

const NOT_FOUND: Route = (response) => {
  response.writeHead(404);
  response.end();
};

async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** A fake daemon that answers each exact request target with its route. */
async function startFakeDaemon(routes: Record<string, Route>): Promise<{
  server: http.Server;
  port: number;
  requested: string[];
}> {
  const requested: string[] = [];
  const server = http.createServer((request, response) => {
    const target = request.url ?? "";
    requested.push(target);
    const route = routes[target] ?? NOT_FOUND;
    route(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address === "object");
  return { server, port: address.port, requested };
}

test("daemon status asks the light scope and reports a running daemon while the full status is held", async () => {
  const dataDir = await tempDir("marc-daemon-held-status-");
  const config = await loadDaemonConfig({ dataDir, token: "secret", port: 0 });
  const fake = await startFakeDaemon({
    "/api/status?scope=daemon": answerWith(LIGHT_BODY),
    "/api/status": HOLD_OPEN
  });
  try {
    const status = await getDaemonStatus({ ...config, port: fake.port });
    assert.deepEqual(fake.requested, ["/api/status?scope=daemon"]);
    assert.equal(status.status, "running");
  } finally {
    fake.server.closeAllConnections();
    fake.server.close();
  }
});

test("daemon status accepts an older daemon that ignores the scope and answers the full status", async () => {
  const dataDir = await tempDir("marc-daemon-old-status-");
  const config = await loadDaemonConfig({ dataDir, token: "secret", port: 0 });
  const fake = await startFakeDaemon({
    "/api/status?scope=daemon": answerWith(FULL_BODY),
    "/api/status": answerWith(FULL_BODY)
  });
  try {
    const status = await getDaemonStatus({ ...config, port: fake.port });
    assert.equal(status.status, "running");
    assert.equal(
      (status as { daemon?: { pid: number } }).daemon?.pid,
      DAEMON_MODULE.pid
    );
  } finally {
    fake.server.closeAllConnections();
    fake.server.close();
  }
});
