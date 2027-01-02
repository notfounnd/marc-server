import assert from "node:assert/strict";
import test from "node:test";
import { connectDaemon, type DaemonFiles } from "../src/cli-open-discovery.js";
import { createDaemonClient } from "../src/cli-open-session.js";

const DAEMON_URL = "http://127.0.0.1:4187";

// The full status of a daemon that ignores the scope parameter.
const FULL_BODY = {
  ok: true,
  sqlite: true,
  modules: {
    daemon: { status: "ready", pid: 4242 },
    workspaceRegistry: { status: "ready", workspaceCount: 0 },
    threadIndex: { status: "ready", workspaces: {} },
    memory: { status: "ready", workspaces: {} }
  }
};

// No runtime state and no token file: the token comes from the environment only.
const FILES: DaemonFiles = {
  readRuntime: async () => undefined,
  readText: async () => undefined,
  dirExists: () => false
};

function recordingFetch(
  status: number,
  body: unknown
): {
  requested: string[];
  fetcher: typeof fetch;
} {
  const requested: string[] = [];
  const fetcher = async (input: string | URL | Request) => {
    requested.push(String(input));
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" }
    });
  };
  return { requested, fetcher: fetcher as typeof fetch };
}

test("the probe asks the light scope of the daemon", async () => {
  const { requested, fetcher } = recordingFetch(200, FULL_BODY);
  await connectDaemon(
    {
      explicitUrl: DAEMON_URL,
      dataDir: "unused",
      env: { MARC_TOKEN: "probe-token" }
    },
    FILES,
    (access) => createDaemonClient(access, fetcher)
  );
  assert.deepEqual(requested, [`${DAEMON_URL}/api/status?scope=daemon`]);
});

test("the probe accepts a daemon that ignores the scope and answers the full status with 200", async () => {
  const { fetcher } = recordingFetch(200, FULL_BODY);
  await assert.doesNotReject(
    connectDaemon(
      {
        explicitUrl: DAEMON_URL,
        dataDir: "unused",
        env: { MARC_TOKEN: "probe-token" }
      },
      FILES,
      (access) => createDaemonClient(access, fetcher)
    )
  );
});
